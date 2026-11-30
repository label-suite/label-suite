# Design

## Context

動機見 `proposal.md` §Why。本 change 沒有端點、資料表、migration 與畫面異動（`api-contract.md`、`ui-design.md` 都是「本次無變更」），也不帶 spec delta（`.openspec.yaml` 設 `skip_specs: true`，clarification P2）。每個決策的完整論證都在 `system-design.md`，這裡只寫選了什麼、為什麼不選另一個，以及實作時要守住的限制。

限制：

- 前端分層照 frontend-agent-rules F1，`lib/` 只能匯入第三方套件與 `lib/` 內部的模組；後端照 backend-agent-rules B1，模組可以依賴 `app.core`，反方向不行；已部署的 migration 不改（B6）。
- 三組要能各自提交、各自 build（clarification Q4）：前端整理、後端常數、e2e。三組之間沒有程式上的相依，e2e 組排最後，因為它要在整理後的前端上跑。

## Goals / Non-Goals

**Goals:**

- 每項整理都要有一條「行為不變」的機械證據：既有測試原封通過，再加鎖住論證的單元測試或逐字比對。
- 本 change 完成的 9 列，每列由一支 e2e 驗證完整的 Then。這些測試都只在真實儀表板上跑，不造訪 `/dev/*`。

**Non-Goals:**

- 不刪除或改寫夾具頁 `/dev/tabs` 與它的 e2e。
- 不處理 #766 可能產生的 Orval 任務角色列舉（見 D10）。
- 不碰 `app/core/` 的內容與匯出，也不碰 `alembic/versions/`。

## Decisions

### D1. 路由位址集中到 `lib/route-paths.ts`

新增 `DATASET_ANALYSIS_LIST_HREF`、`USER_MANAGEMENT_HREF`、`ROLE_SETTINGS_HREF`、`PROFILE_HREF` 四個常數，字面照抄現在 `sidebar-nav-model.ts` 的值。三個使用端改用共用常數：`sidebar-nav-model.ts` 刪掉本地常數，`app-shell-layout.tsx` 的 `profileHref` 改用 `PROFILE_HREF`，`pages/dev-gallery/blocked-section.tsx` 改用 `DASHBOARD_HREF`。`ANNOTATION_HREF` 留在側欄模型，因為它是從 `annotationEntryHref()` 算出來的，不是另一份字面。

- 替代方案：開一個新的 `lib/` 模組專收這四個位址。不採用，原因是 `route-paths` 本來就是「全站共用的路由位址」，拆開會出現兩個放位址的地方。
- 範圍不擴大，搜尋的依據見 clarification Q7。`features/auth/paths.ts` 不動。
- 依據：`system-design.md` §元件清單（前端）第 1 列。

### D2. 任務角色收成 `lib/task-roles.ts`，入口角色取子集

`TASK_ROLES = ["project_leader", "reviewer", "annotator"] as const`，順序跟後端矩陣欄序一致。`TaskRole` 由它推出。這個檔只放值與型別，不放判斷。入口角色宣告為 `ANNOTATION_ENTRY_ROLES = ["annotator", "reviewer"] as const satisfies readonly TaskRole[]`。

- 替代方案一：直接改用三值的 `TaskRole`。不採用，這樣會放寬 07-01 Q15、Q18。
- 替代方案二：用 `Extract<TaskRole, "annotator" | "reviewer">`。不採用，共用型別刪掉一個值時，`Extract` 會悄悄變窄而不報錯；`satisfies` 會直接編譯失敗。
- 替代方案三：放在 `features/` 底下再由 `pages/` 傳入。不採用，理由見 clarification Q5，`lib/route-paths` 已經是先例。
- `features/app-shell/index.ts` 不再轉出 `TaskRole`，全 repo 沒有從 feature 邊界匯入它的地方。
- 依據：`system-design.md` 第 2、2a 列；clarification Q5。

### D3. 後端常數改從 `app.core.permissions` 匯入或推導

- `account.models.SYSTEM_ROLES` 改成匯入，並從 `__all__` 移除，避免同一個值有兩條匯入路徑。
- `admin.models.ROLE_TYPES` 改成 `get_args(PermissionLayer)`。
- `ADMIN_PERMISSION_KEYS` 取 `spec.fixed == {"user": False, "super_admin": True}` 的鍵；`ALWAYS_ALLOWED_PERMISSION_KEYS` 取 `fixed` 不是空的、而且值全為 `True` 的鍵。兩者都依登錄表的順序。
- 判準選 `fixed` 的形狀，不選 `section == "admin"`，原因是 CHECK 約束的語意就是「固定格的值」，段落不是固定格的定義。
- 替代方案：在 `app.core.permissions` 加一組現成的匯出。不採用，因為那會改 core 的公開面，而推導用既有的名稱就做得到。
- 依據：`system-design.md` §元件清單（後端）、§推導後的依賴與 import-linter。

### D4. CHECK 文字以單元測試逐字比對 migration

既有的 `compare_metadata` 不比對 CHECK 的條件文字，而 `create_all` 建出的測試資料庫會直接用 model 上的文字，所以新增 `backend/tests/unit/test_check_constraints_match_migrations.py`：

- 用 `ast` 解析兩支 migration 的原始碼，不 import 它們。找出 `name` 為 `op.f("<約束名>")` 的 `sa.CheckConstraint` 呼叫，取第一個位置參數：字串常數直接用；如果是名稱（`FIXED_CELLS_CHECK`），就找同檔模組層級的賦值，用 `ast.literal_eval` 取值。
- 三句都從 migration 讀出，測試裡不另寫字面；找不到呼叫時測試失敗。
- 斷言三條 CHECK 的 `str(constraint.sqltext)` 與讀出的值逐字相同。
- 另加 `set(SYSTEM_ROLES) == set(get_args(SystemRole))`。

替代方案一：`importlib` 載入 migration 模組，只取 `FIXED_CELLS_CHECK`，另兩句在測試裡寫字面。不採用，測試裡的字面是第二份抄本，migration 和它可能各自被改。
替代方案二：在整合測試裡讀資料庫目錄，比對 CHECK 文字。不採用，SQLite 與 PostgreSQL 回傳的正規化文字不一樣，比對規則會比被測的東西還複雜。dba 只在後端 task 的驗證裡確認 CHECK SQL 沒變，不另開 task，因為資料模型沒有異動。

依據：`system-design.md` §行為不變的證據（後端）。

### D5. `isRecord` 收成 `lib/type-guards.ts`，排除陣列

取代產品程式裡的五份，以及兩支測試檔裡的同語意副本。原本接受陣列的兩支，在每個呼叫點收到陣列時，走的分支都跟收到非物件時相同。逐點的對照見 `system-design.md` §兩處語意選擇。`lib/type-guards.test.ts` 用 `readRouteDeclaration([[]])` 與 `shortcutGroupsFor([[]])` 把這個論證鎖住。

替代方案：保留兩個版本（接受陣列與排除陣列）。不採用，因為同一個概念會留下兩份，issue 第 4 項就是要收掉這個（clarification Q6）。

### D6. `useFocusOnMount` 搬到 `lib/`，只在掛載當下取焦

採用儀表板那份的語意：`enabled` 只在掛載當下讀一次。攔阻畫面把自己的 `useRef` 加 `useEffect` 換成這支 hook。

- 替代方案：採用攔阻畫面那份語意（依 `[focusOnMount]` 重跑）。不採用，原因是儀表板的重試流程會在錯誤區塊還掛著時，把參數從 `false` 翻成 `true`，換成那份語意會多取一次焦點。
- 攔阻畫面的兩個使用端在掛載後都不改參數，所以結果不變。
- `lib/use-focus-on-mount.test.tsx` 鎖住三件事：掛載時為真就取焦；掛載時為假就不取焦；掛載後由假改真不取焦。
- `ui-design.md` 的對應段落依 clarification P1 由 `ui-ux` 修正，以本決策為準。
- 依據：`system-design.md` 第 6 列、§兩處語意選擇；clarification Q6。

### D7. store 那支 hook 改名為 `useWorkspaceTabsSnapshot`，通知變體改用 `ToastVariant`

改名選 store 那支，因為它唯一的使用端本來就以這個別名匯入，改名後只是拿掉別名，`app-shell-layout.tsx` 不必動。`toast-store.ts` 改用 `import type { ToastVariant } from "@/components/ui/toast"`（`features` 匯入 `components` 是允許的方向）。依據：`system-design.md` 第 4、5 列。

### D8. 9 列真實頁面 e2e 的寫法

- 測試寫在 `e2e/app-shell/workspace-tabs.spec.ts`，新開 `test.describe("on the real dashboard (no fixture page)")`。
- 沿用同檔的 `signIn`、`tabBar`、`tab`、`openOverview`、`closeTab`、`expectTitles` 等輔助函式，不另抄一份。
- 每支測試用 `createAccount()` 建自己的帳號，不需要新的種子資料或測試替身。
- 標題以 `[NN-NN-Snn]` 開頭，整段不得造訪 `/dev/*`。
- S53、S54 另外在 `window` 上監聽 keydown，記下 `event.defaultPrevented`，斷言它為 `false`，因為 Playwright 按住 Alt 時不送出字元。
- 夾具頁上的既有測試保留，不加前綴。

替代方案：用只差查詢字串的儀表板頁籤做多頁籤列。不採用，見 clarification Q1。

依據：`system-design.md` §真實頁面 e2e 的列分類。

### D9. `frontend-routes.mdx` 由前端組同步

目錄樹的 `lib/` 列與分層表的 `api/`、`lib/` 列，要寫進 `route-paths` 新收的四個位址與兩值入口角色清單，以及新增的 `task-roles`、`type-guards`、`use-focus-on-mount`。這份文件由寫那段程式的前端 task 一併修改，照常駐文件的四條寫法約束，並在決策紀錄加一列（clarification P3）。`backend-modules.mdx`、`error-codes.mdx`、`endpoint-authorization.mdx`、資料表字典與 ER 都不改（`system-design.md` §常駐文件異動、§資料模型異動）。

### D10. #766 的銜接

如果 #766 用 Orval 產生任務角色列舉，`lib/task-roles.ts` 不能匯入 `api/`。屆時要選：由 `api/` 那份取代 `lib/` 這份，或加一支型別相等的測試。本 change 不預先處理，由主 session 在 #766 留言提醒（clarification 另記）。

## Risks / Trade-offs

- **[風險] 有人改了登錄表 `_SPECS` 的順序或固定格，推導出的 CHECK 文字就會悄悄改變** → D4 的單元測試會失敗，提醒這種改動要搭配新的 migration。
- **[風險] 推導讓資料層間接帶入 `fastapi`** → 「Data layer does not import HTTP」契約允許間接匯入；`lint-imports` 已實測 11 條契約全數 KEPT。後端組仍要再跑一次。
- **[取捨] 07-02-S40 擋不住「不看網址、一律開落點」**，原因是 `/dashboard/dashboard` 本身就是落點 → 依網址判斷的邏輯由 `reconcile-location.test.ts` 覆蓋；acceptance 記錄這項殘留風險（clarification Q3）。
- **[取捨] 統一取焦語意後，攔阻畫面在參數中途改變時不再取焦** → 目前沒有呼叫端會這樣用；D6 的單元測試讓這個語意變成明文。
- **[風險] 07-02-S64 的 ledger 豁免記在 #777，但三張接手 issue 中，最後落地的那張才補測試** → #777、#763、#782 中，不是接手者卻先關閉的那張，要在自己的 PR 裡把 `scenario-ledger.json` 中 07-02-S64 的 `issue` 改指向一張還開著的。否則豁免會變成 `EXPIRED`。
- **[風險] 27 列移交以後，對照報告是否還有 `UNMATCHED`** → ledger 已寫入 `status: "moved"`（clarification「移出本次的驗收標準」）。ledger 只在接手 issue 開著時有效；接手 issue 補上測試時，要移除對應的 ledger 筆。

## Migration Plan

沒有 migration，也沒有資料遷移。部署就是一般的程式更新。

回滾：revert 對應那組的 commit 即可。三組都不改資料庫結構、API 或持久化格式。頁籤保存在瀏覽器分頁裡的資料格式也沒變，所以 revert 後不用清除任何狀態。

## Open Questions

無。
