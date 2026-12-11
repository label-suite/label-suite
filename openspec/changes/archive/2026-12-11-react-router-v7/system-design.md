# System Design

本次無後端與資料變更：沒有新增或修改 Router、Service、Repository、Model 或 Pydantic schema，也沒有 Alembic migration 與 API 異動。變更全在前端路由套件，因此「分層與類別」改畫前端路由的模組與匯入關係，「關鍵情境」畫到路由決定掛載哪個元素（或發出哪個導向）為止，不畫畫面。

前提（維護者 2026-12-11 裁定，system-analysis 待決問題 1）：**沿用 data mode**，即 `createBrowserRouter` 加 `RouterProvider`；只換套件與匯入來源，使用者可見行為不得改變。框架模式、宣告式模式、loader、action、型別安全路由產生器都不在範圍內。

## 分層與類別

### 套件與版本

| 項目           | 現況（`main`）                                             | 本次目標                                                                                                                                                                                       |
| :------------- | :--------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 相依套件       | `react-router-dom` `^6.30.6`（帶入 `react-router` 6.30.6） | `react-router` `^7.18.7`（撰寫時 7.x 最新修補版；公告修補下限 7.18.3），移除 `react-router-dom`（提案，見技術待決 T1）                                                                         |
| 執行環境需求   | —                                                          | `react-router@7.18.7`：peer `react >=18`、`react-dom >=18`、`@types/react >=18`；engines `node >=20.0.0`。本專案 React 19.3.1、Node `>=26.0.0`，皆滿足（`pnpm view react-router@7.18.7` 查證） |
| 新增的直接相依 | —                                                          | 無；`react-router` 7 的執行期相依只有 `cookie`、`set-cookie-parser`                                                                                                                            |
| 加入方式       | —                                                          | `pnpm --filter frontend add react-router@^7.18.7`、`pnpm --filter frontend remove react-router-dom`（Hard Rule 3）                                                                             |

### 匯入對照

`frontend/src` 共 69 個檔案匯入 `react-router-dom`（含 28 個測試與測試輔助檔）。對照如下；左欄是現在用到的全部符號，沒有遺漏。

| 符號                                                                                                         | 用到的檔案數 | v7 匯入來源（提案） | 行為差異                                                                                                                       |
| :----------------------------------------------------------------------------------------------------------- | :----------- | :------------------ | :----------------------------------------------------------------------------------------------------------------------------- |
| `RouterProvider`                                                                                             | 18           | `react-router/dom`  | 與 v6 `react-router-dom` 的 `RouterProvider` 一樣帶 `react-dom` 的 `flushSync`；`react-router` 根匯出的版本不帶（技術待決 T2） |
| `createBrowserRouter`、`createMemoryRouter`、`MemoryRouter`、`Routes`、`Route`、`Navigate`、`Outlet`、`Link` | 各 1–20      | `react-router`      | 無（見「v7 預設行為差異與提案」）                                                                                              |
| `useLocation`、`useNavigate`、`useNavigationType`、`useMatches`、`useParams`、`useSearchParams`              | 各 2–22      | `react-router`      | `useNavigate` 回傳的函式型別改為 `void \| Promise<void>`（D-3）；其餘無                                                        |
| `type RouteObject`、`type NavigateFunction`                                                                  | 2、1         | `react-router`      | `NavigateFunction` 回傳型別同上                                                                                                |

測試檔沒有 `vi.mock("react-router-dom")`，換匯入來源不牽動任何模擬。

### 路由模組與匯入關係

只有 `«changed»` 的類別要改；`«import-only»` 只換匯入來源；`«unchanged»` 不改程式，列出是因為它承載必須維持的行為。

```mermaid
classDiagram
  class react_router {
    <<package v7>>
    +createBrowserRouter(routes: RouteObject[]) DataRouter
    +createMemoryRouter(routes: RouteObject[], opts) DataRouter
    +useMatches() UIMatch~unknown,unknown~[]
    +useNavigationType() NavigationType
    +useLocation() Location
    +useNavigate() NavigateFunction
    +useSearchParams() SearchParamsTuple
    +Navigate(to, replace) null
    +Outlet() ReactElement
  }
  class react_router_dom_entry {
    <<package v7 react-router/dom>>
    +RouterProvider(router: DataRouter) ReactElement
  }
  class App {
    <<import-only app/app.tsx>>
    +App(router: AppRouter, queryClient?: QueryClient) ReactElement
  }
  class createAppRouter {
    <<import-only app/router.tsx>>
    +createAppRouter() AppRouter
    -devRoutes() RouteObject[]
    -adminRoutes() RouteObject
    -appRoutes(devShellRoutes: RouteObject[]) RouteObject[]
  }
  class RouteGuards {
    <<import-only features/auth/route-guards.tsx>>
    +RequireAuthRoute() ReactElement
    +PublicOnlyRoute() ReactElement
    +RootRedirect() ReactElement
    +RequireSystemAdminRoute() ReactElement
    +PageBackdrop() ReactElement
  }
  class useSessionState {
    <<unchanged features/auth/session-query.ts>>
    +useSessionState() SessionState
  }
  class AppRoot {
    <<import-only app/app-root.tsx>>
    +AppRoot() ReactElement
  }
  class AppShellLayout {
    <<changed app/app-shell-layout.tsx>>
    +AppShellLayout() ReactElement
  }
  class useWorkspaceTabs {
    <<changed app/workspace-tabs/use-workspace-tabs.ts>>
    +useWorkspaceTabs(ownerId: OwnerIdOrNull, viewport: ShellViewport) WorkspaceTabsWiring
    -useReconcile(ownerId: OwnerIdOrNull, effects: TabEffects) boolean
  }
  class reconcileLocation {
    <<unchanged features/app-shell 純函式>>
    +reconcileLocation(input, context) ReconcileResult
    +readWorkspaceTabDeclaration(handles: unknown[]) WorkspaceTabDeclarationOrNull
  }
  class ListParamsHooks {
    <<import-only use-task-list-params / use-user-list-params>>
    +useTaskListParams(options: TaskListParamsOptions) TaskListParamsControl
    +useUserListParams() UserListParamsControl
  }
  class NavigateCallers {
    <<changed 13 個非測試檔、21 處>>
  }
  class TestHelpers {
    <<import-only render-*.test-helper.tsx 與 28 個測試檔>>
    +renderGallery() RenderResult
    +renderUserManagement(options) RenderedView
    +renderRoleSettings(options) RenderedRoleSettings
    +renderTaskList(options) RenderedTaskList
  }
  App --> react_router_dom_entry : RouterProvider
  App --> createAppRouter : AppRouter
  createAppRouter --> react_router : createBrowserRouter
  createAppRouter --> RouteGuards : element
  createAppRouter --> AppRoot : element
  createAppRouter --> AppShellLayout : element
  RouteGuards --> useSessionState
  RouteGuards --> react_router : Navigate / Outlet
  AppShellLayout --> react_router : useMatches / useNavigate
  AppShellLayout --> useWorkspaceTabs
  useWorkspaceTabs --> react_router : useMatches / useNavigationType / useLocation
  useWorkspaceTabs --> reconcileLocation
  ListParamsHooks --> react_router : useSearchParams
  NavigateCallers --> react_router : useNavigate
  TestHelpers --> react_router : createMemoryRouter / MemoryRouter
  TestHelpers --> react_router_dom_entry : RouterProvider
  note for NavigateCallers "每處 navigate 呼叫改為 void navigate（D-3），不新增函式"
```

### 元件清單

| 元件                                  | 位置                                                                                                                   | 職責                                                                                                               | 本次                                                                                                              |
| :------------------------------------ | :--------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------- |
| `createAppRouter`、`AppRouter`        | `frontend/src/app/router.tsx`                                                                                          | 路由樹、`handle`、開發頁 `lazy`、`import.meta.env.DEV` 分支                                                        | 只換匯入；`AppRouter = ReturnType<typeof createBrowserRouter>` 保留，不改用 v7 的 `DataRouter` 型別名（最小改動） |
| `App`                                 | `frontend/src/app/app.tsx`                                                                                             | Provider 外包 `RouterProvider`                                                                                     | 匯入改 `react-router/dom`                                                                                         |
| 四個守門與 `PageBackdrop`             | `frontend/src/features/auth/route-guards.tsx`                                                                          | 依 `useSessionState` 決定 `PageBackdrop`、`<Navigate replace>` 或 `<Outlet>`                                       | 只換匯入；判定邏輯不動                                                                                            |
| `AppRoot`、`session-check`            | `frontend/src/app/app-root.tsx`、`session-check.ts`                                                                    | 外殼外層、讀 `useLocation`                                                                                         | 只換匯入                                                                                                          |
| `AppShellLayout`                      | `frontend/src/app/app-shell-layout.tsx`                                                                                | 由 `useMatches()` 的 `handle` 取 `navKey`、`adminSubKey`、`roleIndicator`、`shortcutGroups`                        | 換匯入；`navigate(...)` 前加 `void`（D-3）                                                                        |
| `useWorkspaceTabs`、`useTabEffects`   | `frontend/src/app/workspace-tabs/`                                                                                     | `useMatches` 讀 `handle.workspaceTab`、`useNavigationType` 區分 POP／PUSH／REPLACE、以 `location.key` 每處只判一次 | 換匯入；`navigate(...)` 前加 `void`                                                                               |
| `reconcileLocation`、`NavigationKind` | `frontend/src/features/app-shell/workspace-tabs/`                                                                      | 純函式，不匯入路由套件；`NavigationKind = "POP" \| "PUSH" \| "REPLACE"`                                            | 不動。v7 的 `NavigationType` 值仍是這三個字串                                                                     |
| 列表參數 hook                         | `features/task-management/task-list/use-task-list-params.ts`、`features/admin/user-management/use-user-list-params.ts` | 網址查詢參數即檢視狀態；`setSearch(tidy, { replace: true })` 與一般 `setSearch` 的 push／replace 寫法              | 只換匯入；push／replace 參數原樣保留                                                                              |
| 其餘 `navigate` 呼叫端                | 見 D-3 的檔案清單                                                                                                      | 導向、帶 `state` 的導向                                                                                            | 呼叫前加 `void`                                                                                                   |
| 測試輔助                              | `render-gallery`、`render-user-management`、`render-role-settings`、`render-task-list` 的 `*.test-helper.tsx`          | 以 `createMemoryRouter`／`MemoryRouter` 包住受測元件                                                               | 只換匯入                                                                                                          |

**沿用的共用元件**：守門、`PageBackdrop`、`useSessionState`、`reconcileLocation`、`readWorkspaceTabDeclaration`、四個測試輔助全部沿用，不新增也不改介面。

**新增共用元件：無。** 搜過：`frontend/src` 內所有 `react-router-dom` 匯入（69 檔）、`useNavigate`／`navigate(` 呼叫（非測試 13 檔 21 處，另 2 個測試輔助各 1 處）、`future`／`v7_` 設定（0 處）、`fallbackElement`／`HydrateFallback`／`errorElement`／`loader`／`action`／`useFetcher`／`ScrollRestoration`／`useBlocker`／`basename`／相對路徑 `to`（0 處）。沒有需要包一層「路由轉接器」的地方：v7 的 data mode API 與現用 API 同名同義，包一層只會多一個沒有第二個實作的抽象（agent-rules R4）。

## 關鍵情境

每張圖畫到路由決定掛載哪個元素或發出哪個導向為止。參與者：`Browser`（網址列與歷史）→ `Router`（`createBrowserRouter` 的 data router 與 `RouterProvider`）→ 守門或外殼 → `useSessionState`（TanStack Query 的目前登入狀態查詢）→ 後端 `GET /api/v1/current-session`。這幾張圖的流程與 v6 相同；圖上標出 v7 可能介入的點。

### Scenario: 判定中不顯示內容

```mermaid
sequenceDiagram
  participant Browser
  participant Router as Router (v7 data router)
  participant Guard as RequireAuthRoute
  participant Session as useSessionState
  participant API as GET /api/v1/current-session
  Browser->>Router: 開啟 /dashboard/dashboard
  Router->>Router: matchRoutes（v7 修補後的路徑比對）
  Note over Router: v7 預設以 startTransition 送出路由狀態更新（D-1）
  Router->>Guard: 渲染 AppRoot > RequireAuthRoute
  Guard->>Session: 讀目前登入狀態
  Session->>API: 查詢（尚未回應）
  alt session.data === undefined
    Guard-->>Router: PageBackdrop（只畫底色，不掛 Outlet）
  end
  Note over Guard: 判定前不掛載外殼與儀表板，故沒有主標題與帳號資訊
```

### Scenario: 未登入開啟落點被帶回登入頁

```mermaid
sequenceDiagram
  participant Browser
  participant Router as Router (v7 data router)
  participant Guard as RequireAuthRoute
  participant Session as useSessionState
  participant API as GET /api/v1/current-session
  Browser->>Router: 開啟 /dashboard/dashboard（無登入 cookie）
  Router->>Guard: 渲染 RequireAuthRoute
  Guard->>Session: 讀目前登入狀態
  Session->>API: 查詢
  API-->>Session: 401 AUTH_REQUIRED（前端 API client 延續請求後仍未登入）
  Session-->>Guard: kind = signedOut
  alt signedOut
    Guard-->>Router: Navigate replace to LOGIN_PATH
    Router->>Browser: history.replaceState("/account/login")，不帶 query
  end
  Note over Router,Browser: replace 不新增歷史紀錄，上一頁不回到 /dashboard/dashboard（v6、v7 相同）
```

### Scenario: 已登入的人開登入頁直接進儀表板

```mermaid
sequenceDiagram
  participant Browser
  participant Router as Router (v7 data router)
  participant Guard as PublicOnlyRoute
  participant Session as useSessionState
  participant API as GET /api/v1/current-session
  Browser->>Router: 開啟 /account/login
  Router->>Guard: 渲染 PublicOnlyRoute
  Guard->>Session: 讀目前登入狀態
  Session->>API: 查詢（整個過程只送一次）
  API-->>Session: 200 signedIn
  alt signedIn
    Guard-->>Router: Navigate replace to LANDING_PATH（登入頁不掛載）
    Router->>Browser: history.replaceState("/dashboard/dashboard")
    Router->>Router: 渲染 RequireAuthRoute，讀同一份快取，不再查詢
  end
```

### Scenario: 平台成員被導回儀表板

```mermaid
sequenceDiagram
  participant Browser
  participant Router as Router (v7 data router)
  participant Auth as RequireAuthRoute
  participant Admin as RequireSystemAdminRoute
  participant Session as useSessionState
  Browser->>Router: 開啟 /admin/role-settings
  Router->>Auth: 渲染 RequireAuthRoute
  Auth->>Session: kind = signedIn, role = user
  Auth-->>Router: Outlet（AppShellLayout）
  Router->>Admin: 渲染 RequireSystemAdminRoute
  Admin->>Session: role !== super_admin
  alt 非系統管理員
    Admin-->>Router: Navigate replace to LANDING_PATH
    Router->>Browser: history.replaceState("/dashboard/dashboard")
  end
  Note over Admin: RoleSettingsPage 從未掛載，故沒有 GET /api/v1/role-matrix 與 role-matrix-changes
```

### Scenario: 不存在的路徑依登入狀態導向

```mermaid
sequenceDiagram
  participant Browser
  participant Router as Router (v7 data router)
  participant Root as RootRedirect
  participant Session as useSessionState
  Browser->>Router: 開啟 /no-such-page（無登入 cookie）
  Router->>Router: 只比對到萬用字元 "*"
  Router-->>Browser: Navigate replace to "/"（絕對路徑，不受 v7 splat 相對路徑規則影響，D-2）
  Router->>Root: 渲染 RootRedirect
  Root->>Session: kind = signedOut
  alt signedOut
    Root-->>Router: Navigate replace to LOGIN_PATH
    Router->>Browser: history.replaceState("/account/login")
  else signedIn
    Root-->>Router: Navigate replace to LANDING_PATH
  end
  Note over Browser: 兩次都是 replace，上一頁不回到 /no-such-page
```

### Scenario: 上一頁只在同一個頁籤內移動

```mermaid
sequenceDiagram
  participant Browser
  participant Router as Router (v7 data router)
  participant Shell as AppShellLayout
  participant Tabs as useWorkspaceTabs.useReconcile
  participant Model as reconcileLocation
  Browser->>Router: 在頁籤 B 由 view=overview 切到 view=members（PUSH）
  Router->>Shell: 新 location.key，matches 帶 handle.workspaceTab
  Shell->>Tabs: useLayoutEffect（每個 owner 加 location.key 只判一次）
  Tabs->>Model: navigationType = PUSH，arrival = B 的新網址
  Model-->>Tabs: B 仍是作用中，更新 B 的網址
  Browser->>Router: 上一頁（popstate）
  Router->>Shell: 新 location.key
  Shell->>Tabs: useNavigationType() = POP
  Tabs->>Model: navigationType = POP
  Model-->>Tabs: 仍在 B，網址回到 view=overview，頁籤數 2
  opt 結果帶 navigateTo
    Tabs->>Router: void navigate(url, replace)（D-3：丟棄 v7 回傳的 Promise，時序與 v6 相同）
  end
```

### Scenario: 切回頁籤還原子分頁與捲動

```mermaid
sequenceDiagram
  participant User
  participant Tabs as useWorkspaceTabs
  participant Router as Router (v7 data router)
  participant Scroll as useScrollKeeping
  User->>Tabs: 點頁籤 A（目前在 B）
  Tabs->>Scroll: 記住 B 的 scrollY
  Tabs->>Router: void navigate(A 的網址 view=members&q=alpha&page=3)
  Note over Router: v7 以 startTransition 更新路由狀態（D-1）；本樹沒有 Suspense，轉換提交後 layout effect 照常執行
  Router->>Tabs: 新 location，useReconcile 判定 A 為作用中
  Tabs->>Scroll: showPage 為真時以 window.scrollTo 還原 600px
```

### Scenario: 開發模式可直接開啟健康檢查頁

```mermaid
sequenceDiagram
  participant Browser
  participant Router as Router (v7 data router)
  participant Lazy as route.lazy（/dev/health）
  Browser->>Router: 開發模式開啟 /dev/health（無登入 cookie）
  Router->>Lazy: 初次比對到 lazy 路由，先載入
  Note over Router: 載入完成前 router 尚未初始化：v6 沒給 fallbackElement 時畫空白；v7 畫 HydrateFallback，沒給時同樣是空白，並在開發主控台印一行提示（D-4）
  Lazy-->>Router: { Component: DevHealthPage }
  Router-->>Browser: 掛載 DevHealthPage，網址維持 /dev/health，不經守門
```

### Scenario: 正式建置剪除開發頁

```mermaid
flowchart LR
  A["router.tsx<br/>import.meta.env.DEV ? devRoutes + fixtures : appRoutes([])"] -->|vite build 以 false 取代| B["死分支剪除<br/>dev-health、dev-gallery、dev-tab-fixtures 的 lazy chunk 不產生"]
  C["react-router 7<br/>ESM、sideEffects: false"] --> D["樹搖後只留用到的匯出"]
  B --> E["dist/*.js、*.html<br/>不含 /dev/health、/dev/gallery、/dev/tabs 與夾具文字"]
  D --> E
```

剪除靠 Vite 的 `define` 與死碼消除，與路由套件版本無關；換套件後由既有的正式建置驗證確認沒有回歸（見「測試策略」）。

## 常駐文件異動

本次無常駐文件異動：沒有後端模組、`app/core/` 基礎建設、錯誤碼或端點授權的異動，`backend-modules.mdx`、`error-codes.mdx`、`endpoint-authorization.mdx` 都不改。前端路由的常駐文件 `docs/diagrams/architecture/frontend-routes.mdx` 由 `ui-ux` 維護；其中提到的 `Link` 與 `MemoryRouter` 在 v7 仍是同名匯出、沒有版本字樣，內容在本次仍正確。版本字樣散落的其他文件由 system-analysis 待決問題 6 決定範圍。

## 資料模型異動

本次無資料模型異動。

## 給使用者的介面說明

本次無共用元件異動（`backend/app/core/` 不動；前端也不新增共用元件，只換匯入來源）。

## 權限檢查點

- 守門判定（四段授權順序的第 1、2 段在畫面上的投影）完全不動：`RequireAuthRoute`、`PublicOnlyRoute`、`RootRedirect`、`RequireSystemAdminRoute` 的條件、導向目標與 `replace` 都原樣保留，只換 `Navigate`、`Outlet` 的匯入來源。守門矩陣以 system-analysis「涉及的角色與權限」表為準。
- 後端授權、欄位遮蔽與 API 回應不變；`frontend/src/api/generated` 不應有漂移。
- 測試集答案隔離：無風險。本次不新增端點、欄位或可到達的頁面；路由 `handle` 只帶導覽與頁籤宣告，不含任何作答或答案資料。
- 權限未超出 `docs/specs/00-prd.mdx` §權限矩陣：沒有新增或放寬任何權限。

## v7 預設行為差異與提案

逐項比對 v6.30 的 `v7_*` future 旗標與 v7 移除或改變的 API，對照本專案實際用法。「需 clarification」欄為「是」者屬維護者選擇；其餘是技術判斷，附依據。標「實作時查證」者，是需要以安裝後的套件型別與 CHANGELOG 確認細節，不改變提案方向。

| #    | 項目                                                                                                                                             | v6 現況                                                                      | v7 行為                                                            | 本專案受影響處                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | 提案                                                                                                                                                                                                                                                                                                                       | 需 clarification                       |
| :--- | :----------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------- | :----------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------- |
| D-1  | 路由狀態更新包在 `React.startTransition`（原 `v7_startTransition`）                                                                              | 未開旗標：同步 `setState`                                                    | 預設以 transition 更新                                             | 守門只依查詢結果分支；頁籤 `useReconcile` 在 `useLayoutEffect` 以 `location.key` 判定；路由樹沒有 `Suspense` 也沒有 `React.lazy`（開發頁用 route `lazy`，在 router 內解析，不經 Suspense）                                                                                                                                                                                                                                                                                                                                                                                                                                       | 採用 v7 預設。沒有 Suspense 的樹，transition 提交後 layout effect 照常執行，可觀察行為應不變；以既有守門、頁籤、捲動還原測試與 e2e 證明（見測試策略）。若測試顯示行為改變，**停下回報**，不在測試裡補 `waitFor` 遷就；屆時再決定是否用套件提供的退出開關（實作時查證 7.18 是否有 `RouterProvider` 層級的 transition 開關） | 是（system-analysis 待決 2，附本提案） |
| D-2  | splat 路由內的相對路徑解析（原 `v7_relativeSplatPath`）                                                                                          | 未開旗標                                                                     | splat 路由內的 `.` 相對於完整路徑                                  | 唯一的 splat 是 `*` → `<Navigate replace to="/" />`（絕對）；全專案沒有相對 `to`、`relative=` 或 `..`（搜過非測試檔）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | 無影響，不需處理                                                                                                                                                                                                                                                                                                           | 否                                     |
| D-3  | `useNavigate()` 回傳的函式型別改為 `void \| Promise<void>`                                                                                       | 回傳 `void`                                                                  | data router 下回傳 Promise                                         | ESLint `strictTypeChecked` 含 `no-floating-promises`，非測試 13 檔 21 處 `navigate(...)`（含 `exit.navigate`）會被 `pnpm lint` 擋下；若有作為箭頭函式回傳值傳給期待 `void` 的屬性，另會被 `no-misused-promises` 擋下：`app-shell-layout.tsx`、`workspace-tabs/tab-effects.ts`、`use-workspace-tabs.ts`、`use-google-link-notice.ts`、`blocked-notice.tsx`、`use-verify-email-change-controller.ts`、`use-verify-email-controller.ts`、`google-callback-handler.tsx`、`login-view.tsx`、`use-reset-password-controller.ts`、`task-list-view.tsx`、`use-profile-tab-marks.ts`、`use-task-list-tab-marks.ts`；另兩個測試輔助各 1 處 | 每處改為 `void navigate(...)`，明示丟棄、維持 v6 的「發出即走」時序；**不改成 `await`**，那會改變後續程式的執行時機。不放寬 lint 規則、不加 `eslint-disable`。`setSearchParams` 若也回傳 Promise 同樣處理（實作時以 `pnpm typecheck`、`pnpm lint` 查證）                                                                   | 否                                     |
| D-4  | 初次載入 lazy 路由時的畫面（原 `v7_partialHydration`；`fallbackElement` 移除）                                                                   | 沒給 `fallbackElement`，lazy 載入前畫空白                                    | 畫路由的 `HydrateFallback`；沒給時畫空白，開發模式主控台印一行提示 | 只有 `/dev/health`、`/dev/gallery` 兩條開發頁（正式建置已剪除）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | 不加 `HydrateFallback`，畫面與 v6 相同（空白）；接受開發主控台的提示。加 `PageBackdrop` 會改變開發頁初次畫面，不符「行為不變」                                                                                                                                                                                             | 否（僅開發模式，不影響使用者）         |
| D-5  | `fetcher` 持久性（`v7_fetcherPersist`）、表單 method 正規化（`v7_normalizeFormMethod`）、action 錯誤後不重驗（`v7_skipActionErrorRevalidation`） | 未開旗標                                                                     | 皆為預設                                                           | 沒有 `useFetcher`、`<Form>`、`loader`、`action`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | 無影響                                                                                                                                                                                                                                                                                                                     | 否                                     |
| D-6  | `json`、`defer`、`RouterProvider` 的 `fallbackElement`、`future` 參數上的 `v7_*` 旗標移除                                                        | 未使用                                                                       | 移除                                                               | 無                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | 無影響                                                                                                                                                                                                                                                                                                                     | 否                                     |
| D-7  | v7 新增的 `v8_*` future 旗標（例如 middleware）                                                                                                  | 不存在                                                                       | 預設關閉                                                           | 無                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | 不開任何 future 旗標；開發主控台若出現旗標提示，不為消提示而開旗標                                                                                                                                                                                                                                                         | 否                                     |
| D-8  | 路由 `handle` 與 `useMatches` 的型別                                                                                                             | `RouteObject.handle` 為套件的寬型別；`useMatches()` 的 `handle` 為 `unknown` | 同左                                                               | `readWorkspaceTabDeclaration` 等函式自己收窄 `unknown`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | 最小改動：不新增 `handle` 的泛型型別，沿用現有收窄；不寫 `any`（Hard Rule 7）                                                                                                                                                                                                                                              | 是（system-analysis 待決 5，附本提案） |
| D-9  | `useNavigationType()` 的值                                                                                                                       | `NavigationType` 列舉，值 `"POP"`、`"PUSH"`、`"REPLACE"`                     | 同左                                                               | `reconcileLocation` 的 `NavigationKind` 是同三個字串的聯集，`features/app-shell` 不匯入路由套件                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | 無影響                                                                                                                                                                                                                                                                                                                     | 否                                     |
| D-10 | 路徑比對（本次修補的 ReDoS 所在）                                                                                                                | 6.30.6 受影響                                                                | 7.18.3 起修補                                                      | 所有路徑都是常數加 `:param`，沒有正則或可選段                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | 比對結果應不變；以守門與頁籤的路由測試、e2e 證明                                                                                                                                                                                                                                                                           | 否                                     |

## 測試策略

目標是證明「行為沒變」，不是加新功能測試。原則：既有測試**不改斷言**，只換匯入來源；任何測試需要改斷言或加等待才能通過，都視為行為改變，停下回報（AGENTS.md：故障照停）。

| 層          | 指令或範圍                                                                                                                                                                                                                                                                                            | 證明什麼                                                                                                  |
| :---------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------- |
| 匯入完整性  | `rg "react-router-dom" frontend/ e2e/ package.json pnpm-lock.yaml` 結果為 0（`pnpm-lock.yaml` 只剩 `react-router@7`）                                                                                                                                                                                 | 沒有殘留的雙來源；`react-router` 在鎖檔只有一個版本                                                       |
| 型別與 lint | `pnpm --filter frontend typecheck`、`pnpm --filter frontend lint`                                                                                                                                                                                                                                     | D-3 每處都處理、沒有 `any` 或 `eslint-disable`                                                            |
| 單元與整合  | `pnpm --filter frontend test`，尤其 `app/router.test.tsx`（守門矩陣、`replace` 不留歷史、守門期間只畫底色、只送一次查詢）、`app/app-shell-layout.tabs.test.tsx`、`app/dev-tab-fixtures.test.tsx`、列表參數 hook 測試、`components/blocked-screen.test.tsx`、`pages/dev-gallery/blocked-flow.test.tsx` | `auth-guard`、`workspace-tabs`、`app-shell-sidebar`、`component-gallery` 的既有 Scenario 在 v7 下原樣通過 |
| 正式建置    | `pnpm --filter frontend build`，以及 `frontend-routing`「正式建置剪除開發頁」等 Scenario 的既有驗證                                                                                                                                                                                                   | 剪除機制未被套件結構破壞；建置輸出不含 `/dev/` 字串與夾具文字                                             |
| e2e         | `pnpm --filter e2e test` 全部旅程，重點是 `account/session-guard.spec.ts`、`app-shell/workspace-tabs.spec.ts`、`app-shell/sidebar.spec.ts`、`admin/role-settings*.spec.ts`、`admin/user-management.spec.ts`、`task-management/task-list-tabs.spec.ts`、`system-health/dev-*.spec.ts`                  | 真瀏覽器的歷史紀錄（`replace`、上一頁）、捲動還原、開發頁 lazy 載入在 v7 下不變                           |
| 相依稽核    | `pnpm audit --prod --audit-level high`（移除豁免後）                                                                                                                                                                                                                                                  | GHSA-x8j4-g9rr-8j87 已修補                                                                                |

撰寫時以 `pnpm audit --prod --json` 查證：目前前端的公告只剩 `react-router` 的四筆（高風險 GHSA-x8j4-g9rr-8j87 被豁免；中風險 GHSA-wrjc-x8rr-h8h6、GHSA-337j-9hxr-rhxg、GHSA-7m2v-44vx-v55w），修補下限分別是 7.18.0、7.18.0、7.18.3，升到 `^7.18.7` 後應全部消失。

是否補 e2e 旅程（system-analysis 待決 8）：提案**不新增 e2e**。三種守門導向、上一頁不回被擋頁、頁籤上一頁與捲動還原都已有單元或 e2e 覆蓋（上表）；由 planner 在 tasks 逐條對到既有測試，找不到覆蓋的 Scenario 才補，補的是回歸測試而非新行為。

## 稽核豁免移除

- 與升級**同一個 PR** 移除 `pnpm-workspace.yaml` 的 `auditConfig.ignoreGhsas` 區塊與其上方註解（註解本身寫明「升到 v7 後移除」；#1036 已合併，鎖檔順序沒有衝突）。
- 同步改 `docs/development/architecture.mdx` §部署與維運「CI 安全掃描」列，把「前端只豁免 GHSA-x8j4-g9rr-8j87」改為不留豁免，並在決策紀錄加一列（屬文件同步，範圍依 system-analysis 待決 6）。`.github/workflows/ci.yml` 的 `dependency-audit` 指令不變。
- 移除後 `pnpm audit --prod --audit-level high` 若因**其他**高風險公告失敗：不得把新公告加入豁免（`pnpm-workspace.yaml` 註解明文禁止）；停下回報，由維護者決定另開單或併入（system-analysis 待決 9，撰寫時查證目前沒有這種公告）。

## 技術待決問題

### 延續 system-analysis 的待決問題

| #   | 主題                                          | sd 的處理                                                                                                                               | 狀態             |
| :-- | :-------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------- | :--------------- |
| 1   | 路由模式                                      | 維護者 2026-12-11 已裁定沿用 data mode，本設計照此寫                                                                                    | 已決             |
| 2   | future 旗標與 v7 預設                         | 逐項見「v7 預設行為差異與提案」；只有 D-1（startTransition）是取捨，提案採用預設、以測試證明，失敗即停                                  | 待決（附提案）   |
| 3   | 匯入 `react-router` 或保留 `react-router-dom` | 提案全面改 `react-router`，移除 `react-router-dom`（issue 任務項目的寫法）；細節見 T1、T2                                               | 待決（附提案）   |
| 4   | React、Node 版本相容                          | 已查證：`react-router@7.18.7` peer `react >=18`、engines `node >=20.0.0`，本專案 React 19.3.1、Node `>=26.0.0` 皆滿足；不需先升其他相依 | 已查證，建議結案 |
| 5   | `handle` 型別                                 | 提案最小改動（D-8）                                                                                                                     | 待決（附提案）   |
| 6   | 文件同步範圍                                  | 不屬 sd 決定；本設計只指出 `frontend-routes.mdx` 不需改                                                                                 | 待決             |
| 7   | 是否需要 spec delta                           | 不屬 sd 決定                                                                                                                            | 待決             |
| 8   | e2e 涵蓋範圍                                  | 提案不新增 e2e，見「測試策略」                                                                                                          | 待決（附提案）   |
| 9   | 豁免移除時點                                  | 提案同一個 PR 移除；已查證目前沒有其他高風險公告；之後出現則停下回報，不加豁免                                                          | 待決（附提案）   |
| 10  | 「行為未變」的證據                            | 見「測試策略」的對照表：既有測試不改斷言、全數通過                                                                                      | 待決（附提案）   |

### sd 新增的技術待決

| #   | 問題                                                                                                                                                                                                               | 提案                                                                                                                                                                                   | 狀態 |
| :-- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| T1  | 移除 `react-router-dom` 後，要不要在 `frontend/eslint.config.js` 加一條 `no-restricted-imports` 禁止匯入 `react-router-dom`，防止之後有人又裝回來形成雙來源？                                                      | 加。成本是一條既有 `restrictedImports(...)` 機制內的限制，訊息指向 `react-router`；`frontend/build/eslint-config.test.ts` 的探針若列舉限制集合，要一併更新。不加也能靠審查守住，屬取捨 | 待決 |
| T2  | `RouterProvider` 從 `react-router/dom` 匯入（帶 `flushSync`，與 v6 的 `react-router-dom` 版本等價、官方文件對 DOM 應用的寫法），還是一律從 `react-router` 匯入（單一來源，但少了 `flushSync`，本專案目前沒用到）？ | `react-router/dom`：等價於 v6 現況，之後若有人用 `navigate(..., { flushSync: true })` 不會靜默失效。代價是匯入來源有兩個（`react-router` 與它的子路徑 `react-router/dom`，同一個套件） | 待決 |
| T3  | npm 上已有 React Router 8（8.5.4，2026-12-09 發行，peer `react >=19.2.7`、`node >=22.22.0`）。issue 範圍寫 v7；要不要直接升到 8？                                                                                  | 照 issue 升到 7（`^7.18.7`）。v7 是修補公告所需的最小大版本，8 另有破壞性變更，混在同一單會擴大「行為不變」要證明的範圍；升 8 另開單評估                                               | 待決 |
