# System Design

本 change 沒有新增或修改任何端點、請求流程、資料表或 migration。後端只改兩個 models 檔裡模組常數的來源，改成從 `app.core` 匯入或推導；前端是 `lib/` 底下的收斂；e2e 只加測試。三組都**不改變行為**，每一組怎麼證明行為不變寫在各節的「行為不變的證據」。

依維護者 2026-11-30 的三項決定（會記進 clarification）：

1. 需要多個頁籤的列，**不得**用「只差查詢字串的儀表板頁籤」驗證，移交給最早落地的列表頁（#730 等），本 change 不做
2. 07-02-S36、S61、S64 移交給各自的功能單（#777、#737 等）
3. 一張 PR，依「前端整理 → 後端常數 → 單頁籤列的 e2e」分組提交

## 分層與類別

### 後端：只動 Model 層的模組常數

Router → Service → Repository 這條路線本次完全不變；`account`、`admin` 兩個模組都只有 `models.py` 換掉常數來源。圖中 `<<module>>` 是 Python 模組層級的常數與型別，不是類別；Model 只畫這次涉及的屬性，表間關聯以 ER 為準（兩張表彼此沒有 FK）。

```mermaid
classDiagram
  direction LR

  class core_auth {
    <<module>> app.core.auth（沿用，不改）
    +SystemRole: Literal["user", "super_admin"]
  }
  class core_permissions {
    <<module>> app.core.permissions（沿用，不改）
    +PermissionLayer: Literal["system", "task"]
    +SYSTEM_ROLES: tuple~SystemRole~
    +PERMISSION_REGISTRY: Mapping~PermissionKey, PermissionSpec~
  }
  class PermissionSpec {
    <<dataclass>> 沿用，不改
    +key: PermissionKey
    +layer: PermissionLayer
    +fixed: Mapping~str, bool~
  }

  class account_models {
    <<module>> app.modules.account.models（修改）
    -SYSTEM_ROLES 改為 from app.core.permissions 匯入，不再手抄
  }
  class User {
    <<Model>> users
    +role: str  CHECK ck_users_role_allowed
  }

  class admin_models {
    <<module>> app.modules.admin.models（修改）
    +ROLE_TYPES: tuple~PermissionLayer~ = get_args(PermissionLayer)
    +ADMIN_PERMISSION_KEYS: tuple~str~ 由 PERMISSION_REGISTRY 推導
    +ALWAYS_ALLOWED_PERMISSION_KEYS: tuple~str~ 由 PERMISSION_REGISTRY 推導
    -_SUPER_ADMIN_ONLY: dict  = user→False, super_admin→True
    -_sql_list(values: tuple~str~) str
    -_FIXED_CELLS_CHECK: str
  }
  class AdminRolePermission {
    <<Model>> admin_role_permission
    +role_type: str  CHECK ck_admin_role_permission_role_type_allowed
    +role_key: str
    +permission_key: str
    +allowed: bool  CHECK ck_admin_role_permission_fixed_cells
  }

  class SessionService {
    <<Service>> account.service.session（不改）
    -_ROLES: frozenset~str~ = frozenset(get_args(SystemRole))
  }

  core_permissions ..> core_auth : 匯入 SystemRole
  core_permissions --> PermissionSpec
  account_models ..> core_permissions : 匯入 SYSTEM_ROLES（新增依賴）
  account_models --> User
  admin_models ..> core_permissions : 匯入 PERMISSION_REGISTRY、PermissionLayer（新增依賴）
  admin_models --> AdminRolePermission
  SessionService ..> core_auth : 已由 SystemRole 推導
```

#### 元件清單（後端）

| 元件                                                                                                  | 層                | 本次                                          | 職責與做法                                                                                                                                                                                                                                     |
| :---------------------------------------------------------------------------------------------------- | :---------------- | :-------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `app.core.auth.SystemRole`                                                                            | core              | **沿用 `app/core/` 既有**，不改               | 系統角色值的唯一型別來源                                                                                                                                                                                                                       |
| `app.core.permissions.SYSTEM_ROLES`、`PermissionLayer`、`PERMISSION_REGISTRY`、`PermissionSpec.fixed` | core              | **沿用 `app/core/` 既有**，不改內容也不加匯出 | 系統角色的矩陣欄序、角色層、固定格；`backend-modules.mdx` §`core/` 各模組 的 `permissions.py` 列已列出這些名稱                                                                                                                                 |
| `app.modules.account.models.SYSTEM_ROLES`                                                             | Model（模組常數） | 修改                                          | 刪掉手抄的 `("user", "super_admin")`，改 `from app.core.permissions import SYSTEM_ROLES`；`ck_users_role_allowed` 的組字方式不變。從 `__all__` 拿掉 `SYSTEM_ROLES`（全 repo 沒有從 `account.models` 匯入它的地方），避免同一個值有兩條匯入路徑 |
| `app.modules.admin.models.ROLE_TYPES`                                                                 | Model（模組常數） | 修改                                          | `get_args(PermissionLayer)`，結果 `("system", "task")`，與手抄順序相同                                                                                                                                                                         |
| `app.modules.admin.models.ADMIN_PERMISSION_KEYS`                                                      | Model（模組常數） | 修改                                          | 登錄表中 `spec.fixed == {"user": False, "super_admin": True}` 的鍵，依登錄表順序取 `.value`。比對的形狀就是 CHECK 第一段 `allowed = (role_key = 'super_admin')` 的意思，所以選它當判準，而不是依 `section == "admin"`（段落不是固定格的定義）  |
| `app.modules.admin.models.ALWAYS_ALLOWED_PERMISSION_KEYS`                                             | Model（模組常數） | 修改                                          | 登錄表中 `spec.fixed` 非空且值全為 `True` 的鍵（對應 CHECK 第二段 `OR allowed`）                                                                                                                                                               |
| `account.service.session._ROLES`                                                                      | Service           | 不改                                          | 已經是 `frozenset(get_args(SystemRole))`，來源就是 core；sa 已核對                                                                                                                                                                             |
| `alembic/versions/20261126_1844_…`、`20261127_1427_…`                                                 | migration         | **不動**                                      | 已部署的 migration 保留自己的凍結字面（B6）                                                                                                                                                                                                    |

沒有新增共用元件，所以不必搜尋既有元件（R1 不適用新增）；要收斂的既有元件已在上表逐一指出。

#### 推導後的依賴與 import-linter

新增三條依賴：`account.models → app.core.permissions`、`admin.models → app.core.permissions`（`PERMISSION_REGISTRY`、`PermissionLayer`）、`admin.models → typing.get_args`。`app.core.permissions` 匯入 `app.core.auth`，後者匯入 `fastapi`，所以資料層會**間接**帶入 HTTP 框架。

- 「Data layer does not import HTTP」設 `allow_indirect_imports = true`，間接匯入不算違反
- 「Core does not depend on modules」方向是 core 不得依賴模組；模組依賴 core 是 B1 允許的方向
- 「Modules do not import each other」不受影響：兩個 models 都只匯入 core，沒有跨模組

**已實測**：在 scratchpad 的後端複本（`app/`、`alembic/`、`pyproject.toml`）套上上面的推導，執行 `lint-imports`：`Analyzed 115 files, 412 dependencies`（基準 409，多出的 3 條就是上面三條），**11 條契約全部 KEPT**；同一份複本 `mypy` 兩個 models 檔 `Success: no issues found`。不需要新增 `ignore_imports`。

#### 行為不變的證據（後端）

同一次實測從 SQLAlchemy metadata 讀出推導後三條 CHECK 的 `sqltext`，與目前兩支 migration 的字面逐字相同：

| 約束                                         | 推導後的條件文字（實測輸出）                                                                                                                                                                                                                                                                                  | migration 字面                               |
| :------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :------------------------------------------- |
| `ck_users_role_allowed`                      | `role IN ('user', 'super_admin')`                                                                                                                                                                                                                                                                             | `20261126_1844_7bf0f909ce8f` 第 110 行，相同 |
| `ck_admin_role_permission_role_type_allowed` | `role_type IN ('system', 'task')`                                                                                                                                                                                                                                                                             | `20261127_1427_4180e5b4471c` 第 130 行，相同 |
| `ck_admin_role_permission_fixed_cells`       | `(role_type <> 'system' OR permission_key NOT IN ('admin.user_management.view', 'admin.user_management.manage', 'admin.role_settings.view', 'admin.role_settings.manage', 'admin.platform_overview.view') OR allowed = (role_key = 'super_admin')) AND (permission_key NOT IN ('dashboard.view') OR allowed)` | 同檔 `FIXED_CELLS_CHECK`，`==` 比對為 `True` |

既有測試擋不住「條件文字變了」：兩支整合測試的 `test_migration_matches_the_models` 用 Alembic `compare_metadata`，它**不比對 CHECK 的條件文字**。而 `tests/unit/test_session_service.py`、`test_principal_loader.py` 用 `Base.metadata.create_all` 建表，model 的 CHECK 文字會直接進到那些測試的資料庫。所以要補一支**單元測試**：

- 以 `ast` 解析兩支 migration 檔的原始碼（不 import、不需要 Alembic context），找出 `name` 為 `op.f("<約束名>")` 的 `sa.CheckConstraint` 呼叫，取它的第一個位置參數：是字串常數就直接用（`ck_users_role_allowed`、`ck_admin_role_permission_role_type_allowed`），是名稱就找同檔模組層級的同名賦值、以 `ast.literal_eval` 取值（`ck_admin_role_permission_fixed_cells` 的 `FIXED_CELLS_CHECK`）。三句都從 migration 讀出，測試裡不另寫字面；找不到那個呼叫時測試失敗
- 斷言 `User.__table__`、`AdminRolePermission.__table__` 上三條 CHECK 的 `str(constraint.sqltext)` 與從 migration 讀出的三個值逐字相同
- 另加一條：`set(SYSTEM_ROLES) == set(get_args(SystemRole))`，讓 core 裡「型別」與「有序清單」兩份不會一邊多一邊少（`test_permission_registry.py` 第 177 行只比對清單字面）
- 既有的回歸：`role-permission-matrix` 的「平台成員的系統管理類格寫不成開」「系統管理員的系統管理類格寫不成關」「檢視儀表板的格寫不成關」「非固定格可以改」、`database-migration` 的「角色種類只能是系統或任務」、`test_account_schema.py` 的 `test_role_outside_the_allowed_values_is_rejected`，在 SQLite 與 PostgreSQL 兩層都要照舊通過

順序風險：推導依賴登錄表的條目順序。目前登錄表中五個系統管理鍵的順序恰好等於手抄順序；日後有人調整 `_SPECS` 的順序，新單元測試會失敗，提醒那是要配新 migration 的變更，而不是靜默改掉 CHECK 文字。

### 前端：收進 `lib/` 的五項

```mermaid
classDiagram
  direction LR

  class route_paths {
    <<module>> lib/route-paths.ts（修改）
    +DASHBOARD_HREF: "/dashboard/dashboard"
    +TASK_LIST_HREF: "/task-management/task-list"
    +ANNOTATION_LIST_PATH: "/annotation/annotation-list"
    +DATASET_ANALYSIS_LIST_HREF: "/dataset/dataset-analysis-list"（新增）
    +USER_MANAGEMENT_HREF: "/admin/user-management"（新增）
    +ROLE_SETTINGS_HREF: "/admin/role-settings"（新增）
    +PROFILE_HREF: "/account/profile"（新增）
    +ANNOTATION_ENTRY_ROLES: readonly ["annotator", "reviewer"]（新增）
    +AnnotationEntryRole = typeof ANNOTATION_ENTRY_ROLES[number]
    +annotationEntryHref(role?: AnnotationEntryRole) string
  }
  class task_roles {
    <<module>> lib/task-roles.ts（新增）
    +TASK_ROLES: readonly ["project_leader", "reviewer", "annotator"]
    +TaskRole = typeof TASK_ROLES[number]
  }
  class type_guards {
    <<module>> lib/type-guards.ts（新增）
    +isRecord(value: unknown) value is Record~string, unknown~
  }
  class use_focus_on_mount {
    <<module>> lib/use-focus-on-mount.ts（自 features/dashboard 搬入）
    +useFocusOnMount~E extends HTMLElement~(enabled: boolean) RefObject~E | null~
  }
  class toast_ui {
    <<module>> components/ui/toast.tsx（沿用，不改）
    +ToastVariant
  }

  class sidebar_nav_model {
    <<feature>> features/app-shell/sidebar-nav-model.ts
  }
  class task_role_source {
    <<feature>> features/app-shell/task-role-source.ts
  }
  class dashboard_view {
    <<feature>> features/dashboard/dashboard-view.ts
  }
  class app_shell_layout {
    <<app>> app/app-shell-layout.tsx
  }
  class workspace_tabs_store {
    <<feature>> features/app-shell/workspace-tabs/store.ts
    +useWorkspaceTabsSnapshot() WorkspaceTabsSnapshot（改名）
  }
  class use_workspace_tabs_app {
    <<app>> app/workspace-tabs/use-workspace-tabs.ts
    +useWorkspaceTabs(ownerId, viewport, closeShortcuts) WorkspaceTabsWiring（不改）
  }
  class toast_store {
    <<feature>> features/app-shell/toast-store.ts
    ToastRequest.variant: ToastVariant
  }
  class blocked_screen {
    <<component>> components/blocked-screen.tsx
  }
  class dashboard_sections {
    <<feature>> features/dashboard 的四個區塊元件
  }
  class guards_users {
    <<feature/api>> route-declaration、shortcut-registry、workspace-tabs/serialization、workspace-tabs/declaration、api/envelope
  }

  route_paths ..> task_roles : ANNOTATION_ENTRY_ROLES satisfies readonly TaskRole[]
  sidebar_nav_model ..> route_paths
  sidebar_nav_model ..> task_roles
  task_role_source ..> task_roles
  dashboard_view ..> task_roles
  app_shell_layout ..> route_paths : PROFILE_HREF
  use_workspace_tabs_app ..> workspace_tabs_store : 不再用 as 別名
  toast_store ..> toast_ui
  blocked_screen ..> use_focus_on_mount
  dashboard_sections ..> use_focus_on_mount
  guards_users ..> type_guards
```

`lib/` 依 F1 只能匯入第三方套件：`route-paths` 匯入同層的 `task-roles` 是 `lib` 內部互相匯入，不跨層；`use-focus-on-mount` 只匯入 `react`（先例：`lib/theme.ts` 已匯入 `react`）。`components/` 可匯入 `lib`，`features/` 可匯入 `components`、`lib`，所有新邊都在 `eslint-plugin-boundaries` 現有允許範圍內。

#### 元件清單（前端）

| #   | 元件                                                                       | 本次                                               | 做法與理由                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| :-- | :------------------------------------------------------------------------- | :------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `lib/route-paths.ts`                                                       | 修改                                               | 加 `DATASET_ANALYSIS_LIST_HREF`、`USER_MANAGEMENT_HREF`、`ROLE_SETTINGS_HREF`、`PROFILE_HREF`，字面與現在相同。`sidebar-nav-model.ts` 刪掉第 23–26 行四個本地常數改匯入；`app-shell-layout.tsx` 第 113 行改 `profileHref={PROFILE_HREF}`；`pages/dev-gallery/blocked-section.tsx` 第 24 行改用 `DASHBOARD_HREF`。`ANNOTATION_HREF` 留在 `sidebar-nav-model.ts`（它是由 `annotationEntryHref()` 推出的值，不是另一份字面）。檔頭註解「Paths and the shape of their query strings only」不變，仍不帶任務、任務類型或輸出類型（Hard Rule 5）                                                                  |
| 2   | `lib/task-roles.ts`                                                        | 新增                                               | `TASK_ROLES = ["project_leader", "reviewer", "annotator"] as const`，`TaskRole = (typeof TASK_ROLES)[number]`；順序與後端 `app.core.permissions.TASK_ROLES`（矩陣欄序）一致。只放值與型別，不放任何判斷。`task-role-source.ts` 刪掉第 19 行的本地宣告改匯入，**不再轉出**；`features/app-shell/index.ts` 拿掉 `type TaskRole`（全 repo 沒有從 feature 邊界匯入它的地方）。`dashboard-view.ts` 刪掉 `TaskRoleName` 改匯入，第 10–14 行「因 F1 而複製」的註解改寫成「型別取自 `lib/task-roles`，狀態形狀仍在本地宣告」。測試檔（`sidebar-nav-model.test.ts`、`dashboard-view.test.ts` 的行內聯集）一併改用它 |
| 2a  | `AnnotationEntryRole`（`lib/route-paths.ts`）                              | 修改                                               | sa 待決問題 5：保留兩值限制，以 `ANNOTATION_ENTRY_ROLES = ["annotator", "reviewer"] as const satisfies readonly TaskRole[]` 宣告，`AnnotationEntryRole = (typeof ANNOTATION_ENTRY_ROLES)[number]`。`satisfies` 讓子集裡出現共用型別沒有的值時編譯失敗；`annotationEntryHref("project_leader")` 仍是型別錯誤，07-01 Q15、Q18「例外處置不進標記清單」的邊界不放寬。不用 `Extract<TaskRole, …>`，因為共用型別刪掉一個值時 `Extract` 會靜默縮小而不報錯                                                                                                                                                        |
| 3   | `lib/type-guards.ts`                                                       | 新增                                               | `isRecord`：`typeof value === "object" && value !== null && !Array.isArray(value)`（排除陣列，與 Issue 指定一致）。五支產品程式裡的副本刪掉改匯入；兩支測試檔（`workspace-tabs/store.test.ts`、`lib/i18n/locales.test.ts`）的同語意副本也改匯入，否則收斂後仍留兩份同概念的實作                                                                                                                                                                                                                                                                                                                            |
| 4   | `useWorkspaceTabsSnapshot`（`features/app-shell/workspace-tabs/store.ts`） | 改名                                               | store 那支（無參數、回傳 snapshot）改名為 `useWorkspaceTabsSnapshot`，`index.ts` 同步；`app/workspace-tabs/use-workspace-tabs.ts` 那支（組裝路由、回傳 wiring）維持 `useWorkspaceTabs`。選 store 改名的理由：唯一的使用端本來就以 `as useWorkspaceTabsSnapshot` 別名匯入，改名後只是拿掉別名；`app-shell-layout.tsx` 不必動                                                                                                                                                                                                                                                                                |
| 5   | `ToastRequest.variant`（`features/app-shell/toast-store.ts`）              | 修改                                               | 改成 `import type { ToastVariant } from "@/components/ui/toast"`，四個值與現在相同                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 6   | `lib/use-focus-on-mount.ts`                                                | 自 `features/dashboard/use-focus-on-mount.ts` 搬入 | 見下節的語意選擇。`features/dashboard` 的四個區塊元件改匯入 `@/lib/use-focus-on-mount`，原檔刪除；`components/blocked-screen.tsx` 第 44–51 行的 `useRef`＋`useEffect` 換成 `const headingRef = useFocusOnMount<HTMLHeadingElement>(focusOnMount)`                                                                                                                                                                                                                                                                                                                                                          |

沒有其他寫死的位址要一起收（sa 待決問題 7）：以 `"/(account|dashboard|dataset|admin|task-management|annotation)/` 搜 `frontend/src` 的非測試檔，除了上面三處，只剩 `features/auth/paths.ts` 的登入前帳號頁位址；那是 `features/auth` 自己擁有、只宣告一次的常數，不是重複，不在本 change 範圍。

#### 兩處語意選擇（sa 待決問題 6）

**`isRecord` 統一排除陣列。** 原本接受陣列的兩支（`route-declaration.ts`、`shortcut-registry.ts`）在每個呼叫點，拿到陣列以後讀的都是陣列沒有的具名屬性（`handle.navKey`、`handle.adminSubKey`、`handle.shortcutGroups`、`value.labelKey`、`value.id`），讀到 `undefined` 以後走的分支與「不是物件」完全相同：

| 呼叫點                          | 收到陣列時（現在）                                                | 收到陣列時（收斂後）     |
| :------------------------------ | :---------------------------------------------------------------- | :----------------------- |
| `readRouteDeclaration`          | `NAV_KEYS.find(k => k === undefined)` 為 `undefined` → `continue` | `!isRecord` → `continue` |
| `shortcutGroupsFor`             | `handle.shortcutGroups` 為 `undefined` → 不是陣列 → `continue`    | `undefined` → `continue` |
| `isShortcut`、`isShortcutGroup` | `typeof value.labelKey` 或 `value.id` 不是字串 → `false`          | `false`                  |

兩者只在「陣列身上另外掛了具名屬性」（例如 `Object.assign([], { navKey: "dashboard" })`）時不同。路由的 `handle` 是 `router.tsx` 裡的物件字面，不是使用者輸入，正常操作產生不出這種值。所以統一成排除陣列**對所有可能出現的值結果相同**，不需要保留接受陣列的版本。

**`useFocusOnMount` 採「只在掛載當下讀一次」的語意（儀表板那份）。** 理由：

- 名稱與既有合約都是「on mount」；`dashboard-shell` design D9 明寫「read on mount only」
- 儀表板**依賴**這個語意：`dashboard-page.tsx` 在使用者按「重試」時把 `focusOnMount` 從 `false` 改成 `true`，而這時錯誤區塊 `DashboardLoadError` 還掛著。若改用攔阻畫面那份（依 `[focusOnMount]` 重跑），已掛著的錯誤區塊會在參數翻成 `true` 時再取一次焦；任務角色來源若沒經過「讀取中」就直接再失敗，`retryFocus` 停在 `"requested"`，也會讓同一個已掛載的元件再取焦。這會改變儀表板現有行為
- 攔阻畫面**不依賴**另一種語意：`BlockedScreen` 只有兩個使用端，`pages/dev-gallery/blocked-section.tsx` 傳常數 `false`、`pages/dev-tab-fixtures/fixture-blocked.tsx` 用預設值 `true`，掛載後都不會改參數；改成只讀一次，對這兩個使用端結果相同

所以選儀表板的語意對所有現有呼叫端都不改行為；反方向會改到儀表板。

#### 行為不變的證據（前端）

- 既有測試原封通過，不改斷言：`lib/route-paths.test.ts`、`sidebar-nav-model.test.ts`、`route-declaration` 與 `shortcut-registry` 的測試、`workspace-tabs` 的 `serialization`／`declaration`／`store` 測試、`api/envelope` 的測試、`dashboard-view.test.ts`、儀表板四個區塊的焦點測試、`components/blocked-screen.test.tsx`（「moves focus to the title on arrival」「leaves focus where it was when focusOnMount is false」）、`components/ui/toast.test.tsx`、整個 e2e 套件
- 新增的單元測試：
  - `lib/route-paths.test.ts` 的「names …」那條補上四個新常數的字面（與 `sidebar-nav-model.ts` 現在的字面相同）
  - `lib/task-roles.test.ts`：`TASK_ROLES` 的值與順序；型別層面以 `// @ts-expect-error` 確認 `annotationEntryHref("project_leader")` 編譯不過（放在 `route-paths.test.ts`），證明入口仍只接受兩種角色
  - `lib/type-guards.test.ts`：一般物件為真；`null`、陣列、字串、數字為假；加上上表那一列：`readRouteDeclaration([[]])` 為 `null`、`shortcutGroupsFor([[]])` 只有 Global 組（收斂前後相同，鎖住上面的論證）
  - `lib/use-focus-on-mount.test.tsx`：`enabled` 為真時掛載就取焦、為假不取焦、掛載後由假改真**不**取焦（鎖住選定的語意）
- 靜態：`pnpm --filter frontend typecheck`、`pnpm --filter frontend lint`（含 boundaries）；`check-component-reuse` 照跑
- 全 repo 再搜一次：`isRecord` 的函式宣告只剩 `lib/type-guards.ts` 一處；`"annotator" | "reviewer" | "project_leader"` 的聯集宣告只剩 `lib/task-roles.ts`；`/account/profile` 等四個位址的字面只剩 `lib/route-paths.ts`（與它的測試）

## 關鍵情境

本 change 沒有端點，沒有「Client → Router」的請求流程。後端唯一有流程的是**模組載入時**組出 CHECK 條件文字，以下兩張用既有 spec 的 Scenario 名稱，畫到 metadata 交給資料庫（`create_all` 的測試資料庫）或交給比對測試為止。正式資料庫的約束仍只由 Alembic 的凍結字面建立。

### Scenario: 平台成員的系統管理類格寫不成開

同一條推導也服務「系統管理員的系統管理類格寫不成關」「檢視儀表板的格寫不成關」「非固定格可以改」；四條共用這一張圖。

```mermaid
sequenceDiagram
  participant Loader as Python import（app / 測試）
  participant AdminModels as admin.models
  participant Registry as core.permissions
  participant Meta as SQLAlchemy metadata
  participant DB as 資料庫（Alembic 建的或 create_all 建的）
  Loader->>AdminModels: import app.modules.admin.models
  AdminModels->>Registry: 讀 PERMISSION_REGISTRY
  Registry-->>AdminModels: 24 個 PermissionSpec（依登錄表順序）
  AdminModels->>AdminModels: ADMIN_PERMISSION_KEYS = fixed 為 {user: False, super_admin: True} 的 5 鍵
  AdminModels->>AdminModels: ALWAYS_ALLOWED_PERMISSION_KEYS = fixed 非空且全為 True 的 1 鍵
  AdminModels->>Meta: CheckConstraint(_FIXED_CELLS_CHECK, name="fixed_cells")
  opt 推導結果與 migration 字面不同（登錄表順序或固定格被改）
    Meta-->>Loader: 新單元測試以 sqltext 逐字比對失敗，停下來改走新 migration
  end
  Note over DB: 正式資料庫的 ck_admin_role_permission_fixed_cells 由 migration 的 FIXED_CELLS_CHECK 建立，本次不動
  Loader->>DB: UPDATE admin_role_permission SET allowed = true WHERE role_type='system' AND role_key='user' AND permission_key='admin.user_management.view'
  alt CHECK 成立
    DB-->>Loader: 違反 ck_admin_role_permission_fixed_cells，寫入被拒（與現在相同）
  end
```

### Scenario: 角色種類只能是系統或任務

`users.role` 的 `ck_users_role_allowed` 走同一種路徑（`account.models` 匯入 `core.permissions.SYSTEM_ROLES` 組出 `role IN ('user', 'super_admin')`），以既有測試 `test_role_outside_the_allowed_values_is_rejected` 為回歸，不另畫。

```mermaid
sequenceDiagram
  participant Loader as Python import（app / 測試）
  participant AdminModels as admin.models
  participant Registry as core.permissions
  participant Meta as SQLAlchemy metadata
  participant DB as 資料庫
  Loader->>AdminModels: import app.modules.admin.models
  AdminModels->>Registry: get_args(PermissionLayer)
  Registry-->>AdminModels: ("system", "task")
  AdminModels->>Meta: CheckConstraint("role_type IN ('system', 'task')", name="role_type_allowed")
  Loader->>DB: INSERT admin_role_permission (role_type='global', ...)
  alt role_type 不在兩值內
    DB-->>Loader: 違反 ck_admin_role_permission_role_type_allowed，寫入被拒（與現在相同）
  end
```

### 真實頁面 e2e 的列分類（第 6 項）

外殼內唯一的真實頁是儀表板（`router.tsx` 的 `AppShellLayout` 底下只有 `LANDING_PATH`，其餘是只在開發模式存在的夾具路由）；側欄其他項目指向的頁還不存在，點下去經 `*` → `/` 回到儀表板，開不出第二個真實頁籤。依決定 1，只差查詢字串的儀表板頁籤不算。判準：**Given 能在單一儀表板頁籤上成立，且 Then 的每一句在實作錯誤時都會失敗**（Then 有一句在單一頁籤上必然成立，例如「切到」的目標本來就是作用中頁籤，就不算完整驗證）。

#### 本 change 在單一儀表板頁籤上完成（9 列）

| ID        | Scenario                       | 怎麼在儀表板上成立                                                                                                                                           | 為什麼 Then 會失敗                                                                                                                                                                                              |
| :-------- | :----------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 07-02-S30 | 重開剛關閉的頁籤               | 關掉唯一的「儀表板」頁籤 → 空狀態 → 總覽選單點「重開剛關閉的」（空狀態下選單可開、重開可點，見 `workspace-tab-overview.test.tsx`「沒有頁籤時展開總覽選單」） | 沒重開就仍是空狀態；網址與頁首要回到儀表板                                                                                                                                                                      |
| 07-02-S34 | 清單空時不能重開               | 新帳號登入，什麼都沒關，展開總覽選單                                                                                                                         | 按鈕若可點即失敗                                                                                                                                                                                                |
| 07-02-S38 | 全部關閉後沒有頁籤時顯示空狀態 | 桌機，只有儀表板一個頁籤（「已開的頁籤都沒有未儲存變更」成立），點「全部關閉」                                                                               | 頁籤列文字、內容區三段文字、網址不變各自斷言                                                                                                                                                                    |
| 07-02-S39 | 空狀態點回儀表板               | 承上的空狀態，點「回儀表板」                                                                                                                                 | 頁籤未開或空狀態未消失即失敗                                                                                                                                                                                    |
| 07-02-S40 | 空狀態重新整理依網址重開       | 空狀態、網址停在 `/dashboard/dashboard`，重新整理                                                                                                            | 若還原出儲存的空狀態而不是依網址開頁籤即失敗。限制：網址恰好也是落點，所以擋不住「不看網址、一律開落點」這種錯（clarification Q3：記為殘留風險，由 `reconcile-location.test.ts` 單元測試涵蓋，acceptance 記錄） |
| 07-02-S50 | 按 Alt+Shift+T 重開            | 關掉儀表板頁籤後焦點在 `body`，按 `Alt+Shift+T`                                                                                                              | 與 S30 同一組斷言                                                                                                                                                                                               |
| 07-02-S53 | 輸入框內不攔截關閉鍵           | 只有儀表板頁籤時展開總覽選單、焦點放進篩選框，按 `Alt+W`                                                                                                     | 若被攔截，唯一的頁籤會被關掉變成空狀態；另以 `window` 上的 keydown 監聽記下 `event.defaultPrevented` 必須為 `false`，證明「照常輸入」（Playwright 在按住 Alt 時不送出字元，無法直接看到字元）                   |
| 07-02-S54 | 輸入框內不攔截重開鍵           | 關掉儀表板頁籤（最近關閉非空）→ 空狀態下展開總覽選單、焦點放進篩選框，按 `Alt+Shift+T`                                                                       | 若被攔截，儀表板頁籤會被重開；加上同樣的 `defaultPrevented` 斷言                                                                                                                                                |
| 07-01-S64 | 關閉後沒有任何工作頁籤         | 只有儀表板一個頁籤且作用中，按它的關閉鈕                                                                                                                     | 頁籤列與內容區的空狀態文字、網址不變；頁籤列內沒有任何元素持有焦點                                                                                                                                              |

測試寫在 `e2e/app-shell/workspace-tabs.spec.ts` 新的 `test.describe("on the real dashboard (no fixture page)")`，沿用同檔既有的 `signIn`、`tabBar`、`tab`、`openOverview`、`closeTab`、`expectTitles` 等輔助（不另抄一份）；每條測試標題以 `[NN-NN-Snn]` 開頭，整段**不得**造訪 `/dev/*`。每條測試照既有慣例以 `createAccount()` 建自己的帳號，**不需要新的種子資料或測試替身**。夾具頁上的既有測試保留、不加前綴（它們仍是夾具層的開發驗證）。

完成後 `pnpm check:scenarios --page 07-02 --expand` 不再列出上表 8 個 07-02 ID，`--page 07-01` 不再列出 07-01-S64。

#### 移交（27 列，本 change 不做）

| 接手 issue                                       | ID                                                                                                                                   | 理由                                                                                                                                                                                                      |
| :----------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #730（03-01 任務列表，最早落地的列表頁；決定 1） | 07-02-S21、S22、S31、S32、S33、S37、S43、S45、S46、S47、S48、S49、S51、S52、S68、S69、S71、S76、S81；07-01-S60、S61、S62（共 22 列） | Given 要兩個以上不同的頁籤，或 Then 有一句在單一頁籤上必然成立：S33 的「切到那個頁籤」與 S52 的「沒有切換頁籤」，目標都只能是本來就作用中的那一個（S52 依 clarification Q3 移交）；S45 另需頁籤網址帶參數 |
| #763（03-03 任務詳情）                           | 07-02-S23、S24                                                                                                                       | Given 是「開過多個頁籤」，Then 要「看不到前一位／失效前開過的任務名稱」，得有一個標題帶任務名稱的真實頁籤；任務列表的頁籤沒有任務名稱（clarification Q3 已定）                                            |
| #777（04-02 標記工作區；決定 2）                 | 07-02-S36                                                                                                                            | 前提「全部關閉跳過未儲存的」要有會回報未儲存的真實頁                                                                                                                                                      |
| #737（資料匯入與版本；決定 2）                   | 07-02-S61                                                                                                                            | 要資料匯入與版本的頁籤                                                                                                                                                                                    |
| #777、#763、#782（決定 2）                       | 07-02-S64                                                                                                                            | 七種小標籤要依序同時出現：`Annotate`、`Review`、`Exception Disposition` 屬 #777，`Detail`、`Dry Run RN`、`Official` 屬 #763，`Analysis` 屬 #782；由三張中**最後落地**的那張補                             |

9＋22＋2＋1＋1＋1＝36 列，與 Issue #852 第 6 項的 36 個 ID 一一對上。與 sa 初步分類的差異：S23、S24、S52 從「單頁籤做得到」改列移交（clarification Q3 已定，理由見上表），所以本 change 完成 9 列而不是 12 列。

移交的寫法比照 workspace-tabs 的先例：歸檔時由 `ops` 把各列加進接手 issue 本文的移交清單；Issue #852 第 6 項的完成標準改成「上表 9 列不再列出，其餘 27 列已寫進接手 issue」，由主 session 改 issue 本文。

## 常駐文件異動

本次無常駐文件異動（`backend-modules.mdx`、`error-codes.mdx`、`endpoint-authorization.mdx` 都不需改）：

- 後端模組的分層、類別與主要流程都不變；`backend-modules.mdx` §`core/` 各模組 的 `permissions.py` 列已列出被匯入的名稱，`admin` 一節的「固定格由資料庫 CHECK 擋住被改成別的值」仍然成立
- 前端的 `docs/diagrams/architecture/frontend-routes.mdx`（目錄樹 `lib/` 列、分層表 `api/`、`lib/` 列）要同步新的 `lib/` 內容：`route-paths` 多收四個位址與兩值入口角色清單、新增 `task-roles`、`type-guards`、`use-focus-on-mount`。那是前端的常駐文件，屬 Issue #852 第 1 項的工作，由寫那段程式的前端 task 在同一組一併改（clarification P3），依常駐文件四條寫法約束；本 artifact 不改

## 資料模型異動

本次無資料模型異動。三條 CHECK 的條件文字逐字不變（上面「行為不變的證據（後端）」的實測），不新增 migration、不改已部署的 migration，字典與 ER 都不動，不需跑 `pnpm check:er`。

## 待決問題的延續

| sa # | 處理                                                                                                                                                         |
| :--- | :----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | 依決定 3：一個 change、一張 PR，三組依序提交                                                                                                                 |
| 2    | 依決定 2：S36、S61、S64 移交，見上面「移交」表                                                                                                               |
| 3    | 依決定 1：多頁籤列移交 #730；S23、S24 移交 #763、S52 移交 #730、S40 在本 change 完成並記殘留風險（clarification Q3 已定）                                    |
| 4    | 依指示採 (a)：放 `lib/task-roles.ts`，比照 `lib/route-paths` 先例，不改 F1                                                                                   |
| 5    | 以 `satisfies readonly TaskRole[]` 的子集常數保留兩值限制，見元件清單 2a；不放寬 07-01 Q15、Q18                                                              |
| 6    | `isRecord` 排除陣列、`useFocusOnMount` 只讀掛載當下；兩者對所有現有呼叫端結果相同，見「兩處語意選擇」。建議 clarification 列為 P（已有結論，不需維護者裁定） |
| 7    | 搜過，除三處外沒有重複的登入後位址；範圍不擴大                                                                                                               |

## 技術待決問題

1. **S23、S24、S52、S40 的歸屬**：已由 clarification Q3 定案，依本設計的建議：S23、S24 移交 #763，S52 移交 #730，S40 在本 change 完成；「不看網址、一律開落點」的殘留風險由 `reconcile-location.test.ts` 涵蓋，記進 acceptance
2. **#766 的影響**：若 #766 的 API 契約產生了任務角色列舉（Orval 產物），`lib/task-roles.ts` 不能匯入 `api/`（F1：`lib` 不匯入任何專案層），屆時要決定是由 `api/` 那份取代 `lib/` 這份、還是加型別相等的測試。本 change 不處理，記給 #766
3. 效能、交易邊界、session 生命週期：不適用（沒有請求流程、沒有資料庫寫入路徑的改動；常數在模組載入時算一次）
