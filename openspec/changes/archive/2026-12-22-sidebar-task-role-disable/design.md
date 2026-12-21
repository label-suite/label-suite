# Design

動機見 [proposal.md](./proposal.md) §Why；要求見 `specs/` 六個 delta；決議見 [clarification.md](./clarification.md)（Q1–Q7、D1–D8）。下文的「sd」指 [system-design.md](./system-design.md)，「ud」指 [ui-design.md](./ui-design.md)，「ac」指 [api-contract.md](./api-contract.md)。這一份只寫那三份沒有寫、或寫了但需要在這裡選定取捨的做法。

## Context

- 後端：`backend/app/core/permissions.py` 的 `PERMISSION_REGISTRY` 是上限、初始值與固定格的唯一來源；角色設定的儲存檢查、已儲存矩陣的可信判斷、回應的 `fixed` 與授權第 3 步的交集都只讀它（sd §元件清單）。審核員的 `dataset.stats.view`、`dataset.quality.view`、`dataset.ingestion.view` 目前是上限內、初始為開。資料庫目前的 Alembic head 是 `4ae0a68be1b3`（開工時再確認）。目前沒有任何 `dataset.*` 端點（clarification D1）。
- 前端：`frontend/src/features/app-shell/task-role-source.ts` 的 `useTaskRoleSource` 是側欄與儀表板共用的任務角色來源，目前每個登入期間只讀一次 `getTaskRoleSummary`；`sidebar-nav-model.ts` 的 `buildSidebarNav` 把每條角色規則集中在一個純函式，現況只回傳「被擋下」（`blocked`）一個欄位，「資料集分析」的擋下條件看目前任務的角色。`04-01` 標記清單與 `05-01` 分析列表的頁面都不存在（clarification Q1、Q2）。
- 契約：沒有新端點、沒有欄位異動（ac §端點總覽）；`getRoleMatrix`、`updateRoleMatrix` 的語意收窄，`getTaskRoleSummary`、`getDashboardEntryAccess` 不變。

## Goals / Non-Goals

**Goals:**

- 審核員資料集三格的上限只改在登錄表一處，其餘後端元件不為這次寫新分支。
- 既有資料庫的矩陣在升版時被修正成可載入的狀態，不需要部署者手動處理。
- 側欄的「畫成停用」與「點下去要不要擋」是兩個獨立判斷；停用狀態不在同一頁凌空改變。
- 卡 B、卡 C 改成說明卡，沒有死連結。

**Non-Goals:**

- 不建 04-01、05-01 的頁面、路由或空狀態，不建任何 `dataset.*` 端點（Q1、Q2、D1）。
- 不改 `getTaskRoleSummary` 的欄位或範圍（Q4）、不刪 `canCreateTask`（D5）。
- 不改 `docs/specs/`、PRD、`design/prototype/`、`design/system/`（D7）；`tooltip.md` 補變體屬 `design/system/`，見決策 D9 的處理。

## Decisions

### D1. 上限只改登錄表，其餘沿用（sd §元件清單、§權限檢查點）

三筆 `_task(...)` 項目改兩處：審核員欄的 `ceiling` 改為上限外、`initial` 改為關。`fixed` 由 `ceiling` 推出，所以角色設定的儲存拒絕（`fixed_cell`）、載入拒絕（06-02-S80）、回應的 `fixed: true` 與授權第 3 步的交集不需改程式。

- 替代方案：在 `Authorizer` 或 `matrix_rules.py` 另寫「審核員不得讀資料集」的分支。否決：上限只有一個來源是 #1022 建立的做法（sd 的設計主軸），另寫分支會讓上限與固定格分叉。
- 取捨：沒有端點可以驗「審核員得到 403」，所以授權層以探針式的任務範圍操作測（D1 of clarification；見 specs `permission-authorization`）。

### D2. 資料修正 revision：自帶字面清單、有改到才升版、不寫稽核（sd §資料模型異動；clarification Q6）

新增一個 Alembic revision，接在目前 head 之後：用字面常數三組 `(role_key, permission_key)`，把 `role_type='task'`、`role_key='reviewer'` 且 `allowed` 為真的這三列改成假並更新 `updated_at`；有改到才把矩陣版本加一；`downgrade` 為空操作；不 import 應用程式；記一行 `roleMatrix=reviewer_dataset_cells_reset cells=<n>`。

- 替代方案 A：修改 `62c090bfe99d`。否決：已部署的 migration 不得修改。
- 替代方案 B：只在版本大於 1 時升版，讓全新資料庫維持 1（system-design T1 的選項 B）。否決：多一個沒有被先前遷移驗證過的分支，且 Q6 已定「照上次的做法」；代價是全新資料庫版本由 1 變 2，`test_head_has_both_matrix_tables_with_62_cells_and_version_1` 改預期 2 並註明原因。
- 替代方案 C：遷移同時寫稽核事件。否決（Q6）：遷移是部署步驟不是管理員操作，與 `62c090bfe99d` 一致。
- 測試的兩個接縫：（1）整合測試的 `matrix_db` 在每個測試前後呼叫 `reset_matrix`（`backend/tests/integration/conftest.py`），它重寫的是 `4180e5b4471c` 的字面種子（審核員三格為開、版本 1），不會讀遷移後的 head。所以 `reset_matrix` 要在種子之後，用新 revision 的 `REVIEWER_DATASET_CELLS`（以 `ScriptDirectory` 讀取，做法同 `_admin_seed`）把三格改成關，版本刻意維持 1，讓「重設後的矩陣」逐格等於登錄表、而版本仍是共用夾具的基準值 1，docstring 寫明這是刻意的。（2）PostgreSQL 的整合測試共用一個資料庫，任何斷言「全新資料庫版本為 2」的測試都必須在測試內先 `downgrade` 到 `ACCOUNT_REVISION` 再 `upgrade head`（做法同 `test_upgrade_after_downgrade_rebuilds_the_same_initial_matrix`），不能依賴先前測試留下的狀態。
- 並發：遷移在 Alembic 升版交易內；持舊版本的管理員存檔得到版本衝突，且舊畫面送成開仍因 `fixed_cell` 被拒，不會寫入壞資料（sd T1）。

### D3. 側欄兩個獨立判斷：顯示的停用、點擊時的擋下（ud §狀態管理；規格 07-01 第 12 條、Q30）

`buildSidebarNav` 回傳每個導覽項兩個欄位：`disabled`（含說明鍵）與 `blocked`（含落點），不合併。

- `disabled` 由側欄目前顯示的那一份任務角色（`heldRoles`）決定：標記作業在 `heldRoles` 為空時停用；資料集分析在沒有 `project_leader` 時停用。任務角色來源讀取中或失敗時兩者都為 `false`（Q7）。
- `blocked` 只對「畫成可點」的項目有意義，由點擊那一刻重新取得的摘要決定（見 D4）。資料集分析的擋下條件由「目前任務的角色」改成「`heldRoles` 沒有 `project_leader`」，與 `disabled` 同一個條件，只是取值時間不同。
- 替代方案：把兩者合併成一個欄位（畫成停用就是擋下）。否決：S13、S19、S101 描述的正是「畫成可點、點下去才發現已沒有角色」的情況，合併後這些 Scenario 永遠到不了。

### D4. 重新取得的時機：換頁時背景重讀，擋下判斷在點擊時讀最新值（clarification Q5；specs `app-shell-sidebar`「停用狀態從下一次操作起才更新…」）

- `useTaskRoleSource` 對 `getTaskRoleSummary` 設 `staleTime: 0`，並在站內換頁（路徑變動）時重新取得；仍不在視窗回焦時重讀、不輪詢。重讀期間沿用上一份答案（`status` 維持 `ready`），所以停用狀態只在新答案回來時改變，不閃爍，也不在同一頁凌空改變（S101）。
- 被擋下的判斷：使用者一般左鍵點擊一個畫成可點的「標記作業」（第三個導覽項讀作「標記作業」或「審核作業」時；讀作「例外處置」時連到任務列表，不檢查）或「資料集分析」時，點擊處理器先 `preventDefault`，再以 `fetchQuery`（`staleTime: 0`）讀一次最新摘要，等結果回來才決定去向：沒有符合條件的角色就前往落點並帶一次性說明（既有的 `blockedNoticeState`），否則前往連結。
  - 讀取進行中，同一個項目的重複點擊一律忽略（只導覽一次）。
  - 讀取失敗，或超過 2 秒仍未回應，就照連結前往、不擋（與 Q7 一致，不拿猜測擋人）；之後才回來的結果不再改變去向。2 秒的理由：這是一次只回角色名稱的小查詢，正常遠低於 200 毫秒，2 秒是使用者仍把等待當成導覽、而非「沒反應」的上限。
  - 讀回的結果寫進查詢快取，所以側欄的顯示也跟著更新。
  - 讀取進行中，被點的項目標 `aria-busy="true"`（讀取結束即移除），讓輔助科技知道導覽在進行；視覺不變。
- 替代方案 A：擋下也用顯示的那份答案。否決：與 `disabled` 同一份資料，S13、S19 的情境（顯示可點、其實已沒有角色）不會發生，那兩個 Scenario 無法成立。
- 替代方案 B：輪詢或回焦重讀讓側欄即時更新。否決：Q5 明定換頁才重讀、S101 要求停用狀態不凌空改變。
- 取捨：這兩個項目的點擊多一次請求，換頁時背景重讀還會再一次，兩次都接受（單一小查詢，只在一般左鍵點擊這兩項時發生），不為省這一次另寫「剛讀過就略過」的判斷。

### D5. `DisabledNavItem` 與 `TooltipAnchor`（ud §元件樹；clarification D3、D4）

停用項不是 router 連結：新元件 `frontend/src/components/app-shell/disabled-nav-item.tsx`（`role="link"`、`aria-disabled="true"`、`tabIndex=0`、名稱 `aria-label`、說明用視覺隱藏元素加 `aria-describedby`，Enter、空白鍵與點擊不動作）。說明泡泡沿用 `components/ui/tooltip.tsx`，在同檔新增 `TooltipAnchor`（無樣式、`asChild`，給非「?」鈕的元素當觸發器）與「導覽項說明」變體（最寬 `min(280px, 100vw − 32px)`、行高 1.6），`theme.css` 補 `--color-on-ink` 別名。桌面用滑鼠移上與聚焦；手機用受控 `open`，點擊開啟，4 秒、點別處、Esc、縮放或捲動時收起。

- 替代方案：另做一個專用泡泡元件。否決：frontend-agent-rules F5（同一概念的共用元件放 `components/`），共用 tooltip 已有 Radix 的碰撞偵測與層級。
- 風險：Radix 開啟時多放一份 `role="tooltip"` 文字，要確認說明只被朗讀一次（見風險）。
- 判斷桌面或手機用現有的 `useShellViewport`，不另讀視窗寬度。

### D6. 儀表板說明卡：`ActionEntryCard` 的 `action` 與 `note` 二選一（ud §元件樹；clarification D2）

沿用 `frontend/src/features/dashboard/action-entry/action-entry-card.tsx`，把 `cta` 與 `href` 改成互斥的 `action`（按鈕）或 `note`（一個 `<p>`，放在原按鈕位置）。說明卡不可聚焦、不加 `aria-describedby`。語言檔刪除 `entry.cards.annotator.cta`、`entry.cards.reviewer.cta` 與舊副標，不留死鍵；`lib/route-paths.ts` 只給儀表板用的入口角色參數若已沒有其他使用者就一併移除（同一條程式路徑的清理）。

### D7. 角色設定頁不改元件（ud §角色設定）

鎖頭與停用勾選框由後端回的 `fixed`、`allowed` 決定，元件自然出現。前端只改測試資料：`frontend/src/test/role-matrix-fixtures.ts` 與 MSW mock 的矩陣改為 26 格固定關閉。

### D8. 文案與語言檔

所有字面逐字照規格 07-01 Q31、Q32、Q33、02-01 Q24、Q25（ud §文案表）。`appShell.json` 新增 `navHint.annotation`、`navHint.datasetAnalysis`，改 `blocked.datasetAnalysis`；`dashboard.json` 改 `entry.subtitle`、`entry.subtitleTwoCards` 並新增 `entry.cards.annotator.note`、`entry.cards.reviewer.note`。中英文兩份同時改，缺翻譯回退繁體中文是既有機制。

### D9. 常駐文件與設計系統文件的時機

`backend-modules.mdx`、`data-table-dictionary.mdx`、`database-schema.er.json`、`frontend-routes.mdx` 在規劃階段已寫進「規劃」的內容；各實作 task 在同一個 task 內依實際程式校正（revision 編號由 `[@dba]` 填入，路徑與名稱由寫那段程式的角色校正）。`error-codes.mdx`、`endpoint-authorization.mdx` 由 `[@backend-developer]` 在後端 task 校正。`design/system/components/tooltip.md` 補「導覽項說明」變體是 clarification D3 明定的實作階段工作，由 `[@frontend-developer]` 在建 `TooltipAnchor` 的 task 內完成；除此之外不碰 `design/`。

## Risks / Trade-offs

- [點擊前多一次摘要請求，使側欄點擊延遲或重複導覽] → 只對兩個項目、只在一般左鍵點擊時發生；讀取中忽略重複點擊；讀取失敗或超過 2 秒就照連結前往不擋；前端測試涵蓋「讀取慢或逾時仍前往」與「連點只導覽一次」。
- [全新資料庫的矩陣版本由 1 變 2，既有測試與 e2e 夾具若寫死 1 會失敗；PostgreSQL 共用一個測試資料庫，斷言版本 2 的測試會受先前測試影響] → `reset_matrix` 維持版本 1（見 D2），斷言 2 的測試在測試內先降回 `ACCOUNT_REVISION` 再升到 head；1.2 內一併改預期值並註明原因；全套檢查（SQLite 與 PostgreSQL）在 1.4 跑。
- [Radix tooltip 與 `aria-describedby` 讓螢幕閱讀器念兩次說明] → `DisabledNavItem` 的泡泡標 `aria-hidden`、說明只經 `aria-describedby` 讀一次；前端測試檢查可及性樹，驗收階段再以可及性樹抽查。
- [`04-01`、`05-01` 頁面不存在，e2e 只能驗到「點擊導向的網址」] → 與 clarification Q1、Q2 一致，Scenario 只寫側欄半段；`scenario-ledger.json` 記 `partial` 並指向 #773、#738。
- [`dashboard` 對舊 Scenario（02-01-S15 的前一版「從儀表板行動入口卡進入不被擋下」）的測試與 e2e 夾具殘留] → 前端 task 內刪除對應舊斷言，`pnpm check:scenarios` 作為驗證。
- [共用層改動（`task-role-source.ts`、`components/app-shell/`、`components/ui/tooltip.tsx`、`styles/theme.css`）] → 依 AGENTS.md Dispatch，本 change 不與其他共用層改動並行；tasks 的前端群組依序執行。

## Migration Plan

1. 先部署含新 revision 的後端：升版時把審核員三格存成開的列改成關、有改到才升版；不需停機。
2. 前端與後端可同時或任一順序上線：側欄與儀表板不依賴新端點；角色設定頁對舊後端（三格仍可開）仍能顯示，只是三格不是固定格。
3. 回滾：程式回滾即可；`downgrade` 為空操作，不還原已改成關的三格（審核員的三格本來就是上限外，還原成開會讓 06-02-S80 拒絕載入）。回滾後若要重新允許，必須由維護者先改規格與 PRD。
4. 驗證：兩種資料庫各跑一次升版測試（存成開 → 關且版本加一、已是關 → 版本不動、全新資料庫版本為 2）。
