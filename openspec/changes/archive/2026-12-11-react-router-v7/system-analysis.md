# System Analysis

## 需求依據

本變更是技術遷移，沒有 `docs/specs/` 的業務規格可追溯（依 `openspec/config.yaml` context 與 spec-migration D4，改追溯到 ADR、規則文件與維護者指定的 issue）。使用者可見的業務行為由既有規格與既有 capability 定義，本變更不得改變它們。

| 來源                                                                                   | 章節／編號                                                             | 摘要（一句）                                                                                                             |
| :------------------------------------------------------------------------------------- | :--------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------- |
| Issue #881                                                                             | 目的、任務項目、留言（2026-12-09 併入 #839、2026-12-11 移回優先）      | 前端 React Router 6.30.6 落在 GHSA-x8j4-g9rr-8j87（路徑比對 ReDoS，受影響 `>=6.0.0 <7.18.3`），6.x 沒有修正版，須升到 v7 |
| 公告                                                                                   | GHSA-x8j4-g9rr-8j87                                                    | 修補版只在 7.18.3 以上                                                                                                   |
| `docs/development/architecture.mdx`                                                    | §技術選型（前端列）、§部署與維運（CI 安全掃描列）、決策紀錄 2026-12-02 | 前端技術選型寫「React Router v6」；`dependency-audit` 暫時豁免此公告，升級後移除                                         |
| `docs/development/adr/005-frontend-architecture.mdx`                                   | D1                                                                     | 路由用 React Router v6，沿用自 scaffold，沒有記錄比較過其他選項                                                          |
| `docs/development/rules/frontend-agent-rules.mdx`                                      | 版本與框架列、決策紀錄 2026-11-10                                      | 規則文件同樣寫 React Router v6                                                                                           |
| `openspec/config.yaml`                                                                 | `ui-design` 規則「路由 React Router v6」                               | 規劃規則裡的版本字樣須同步（#730 規劃回修時發現，併入本單）                                                              |
| `docs/diagrams/architecture/frontend-routes.mdx`                                       | §路由、§前端骨架 › 登入狀態與守門、§元件展示頁                         | 路由與守門的常駐文件，內文引用 React Router 的 `Link`、`MemoryRouter`                                                    |
| `pnpm-workspace.yaml`                                                                  | `auditConfig.ignoreGhsas`                                              | 豁免區塊註明「升到 v7 後移除，不得加入其他公告」                                                                         |
| `openspec/specs/frontend-routing`、`auth-guard`、`app-shell-sidebar`、`workspace-tabs` | 見「業務流程」表                                                       | 路由、守門、導向、頁籤的可測契約，遷移前後必須維持                                                                       |
| Issue #839（已併入）                                                                   | 2026-11-28 查證的觸發條件                                              | 之後若加入由網址參數決定的導向（例如登入後回原頁），升級須排在它之前                                                     |
| `AGENTS.md`                                                                            | Hard Rule 7（TypeScript 不用 `any`）、Hard Rule 3（用 `pnpm add`）     | 遷移不得放寬型別，依賴變更只能用 pnpm                                                                                    |

## 範圍

- 這次包含：
  - 前端路由套件由 `react-router-dom` 6.30.x 升到 React Router v7（修補版 7.18.3 以上）；匯入來源、`router.tsx`、守門、測試輔助依 v7 調整。
  - 盤點受影響範圍：目前 `frontend/src` 內約 70 個檔案匯入 `react-router-dom`（含約 25 個測試與測試輔助檔），用到的 API 為 `createBrowserRouter`、`createMemoryRouter`、`RouterProvider`、`MemoryRouter`、`Routes`／`Route`、`Navigate`、`Outlet`、`Link`、`useLocation`、`useNavigate`、`useNavigationType`、`useMatches`、`useParams`、`useSearchParams`，以及型別 `RouteObject`、`NavigateFunction`；另有路由 `handle` 與 `lazy`。
  - 同步文件：`architecture.mdx` 技術選型與決策紀錄、ADR-005 D1 與 `frontend-agent-rules.mdx` 的版本字樣、`openspec/config.yaml` ui-design 規則、`frontend-routes.mdx` 內提到版本或 API 之處（若有差異）。
  - 移除 `pnpm-workspace.yaml` 的 `ignoreGhsas` 豁免區塊與 `architecture.mdx` §部署與維運對應敘述，並確認 `pnpm audit --prod --audit-level high` 通過。
  - 前端 lint、typecheck、test、build 與 e2e 全過。
- 這次不包含：
  - 任何使用者可見行為、畫面、文案、路徑、頁籤規則、守門規則的變更；`docs/specs/`、`design/prototype/`、`design/system/tokens/` 不動（Ready gate：只換路由套件，不需對照）。
  - 後端、API 契約、資料模型。
  - 登入後回到原頁、由網址參數決定的導向等新功能（#839 的觸發情境，本單只確保升級排在它之前）。
  - 其他間接相依升版（由 #1036 處理，本單被它擋住，兩者都會改 `pnpm-lock.yaml`）。
  - 順手引入 v7 新能力（框架模式、loader、action、型別安全路由產生器等）；是否採用屬待決問題 1、2，未決前不納入。

## 涉及的角色與權限

不新增也不改變角色或權限。遷移只動「誰能到達哪個頁面」的前端守門實作方式，不改判定結果。下表是必須維持的守門矩陣（來源：`openspec/specs/auth-guard`、`frontend-routing`、`app-shell-sidebar`）。

| 路由群                                                          | 路徑（常數來源）                                                                                                            | 未登入訪客              | 已登入一般成員                                            | 已登入系統管理員 |
| :-------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------- | :---------------------- | :-------------------------------------------------------- | :--------------- |
| 僅限未登入（`PublicOnlyRoute`）                                 | 登入、註冊、忘記密碼、設定密碼（`LOGIN_PATH`、`REGISTER_PATH`、`RESET_REQUEST_PATH`、`RESET_PASSWORD_PATH`）                | 顯示頁面                | 取代目前紀錄導向 `LANDING_PATH`，頁面不掛載               | 同左             |
| 不經守門                                                        | 註冊驗證連結（`VERIFY_EMAIL_PATH`）、換 Email 驗證連結（`VERIFY_EMAIL_CHANGE_PATH`）、Google 回調（`GOOGLE_CALLBACK_PATH`） | 顯示頁面                | 顯示頁面，不被導走                                        | 同左             |
| 需登入（`RequireAuthRoute`）＋登入後外殼                        | 儀表板（`LANDING_PATH`）、個人設定（`PROFILE_HREF`）、任務列表（`TASK_LIST_HREF`）                                          | 取代目前紀錄導向登入頁  | 顯示頁面                                                  | 顯示頁面         |
| 需系統管理員（`RequireSystemAdminRoute`），巢在登入守門與外殼內 | 使用者管理（`USER_MANAGEMENT_HREF`）、角色設定（`ROLE_SETTINGS_HREF`）                                                      | 導向登入頁              | 取代紀錄導向 `LANDING_PATH`，無說明，頁面不掛載、不送請求 | 顯示頁面         |
| 依登入狀態導向                                                  | `/`                                                                                                                         | 導向登入頁              | 導向 `LANDING_PATH`                                       | 同左             |
| 萬用字元                                                        | `*`（任何未註冊路徑）                                                                                                       | 先導向 `/` 再依狀態導向 | 同左                                                      | 同左             |
| 僅開發模式、不經守門                                            | `/dev/health`、`/dev/gallery`（延遲載入）                                                                                   | 顯示頁面                | 同左                                                      | 同左             |
| 僅開發模式、經守門與外殼                                        | `/dev/tabs` 與其下夾具頁                                                                                                    | 導向登入頁              | 顯示頁面                                                  | 顯示頁面         |

守門判定期間（工作階段查詢尚未回覆）只畫頁面底色，不得閃現頁面內容（`auth-guard` 「畫面判定完成前不顯示任何頁面內容」）。

## 業務流程

不適用：本變更沒有對應的 `docs/specs/` 規格，也不新增或改變任何業務流程。遷移必須維持的行為，由下列既有 capability 的可測契約定義，system-analysis 只引用、不重畫。

| 既有 capability            | 引用的 Requirement                                                                                                                                                                 | 遷移時必須維持                                                                                                                                                         |
| :------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `frontend-routing`         | 每頁設定瀏覽器標題                                                                                                                                                                 | 十二個頁面標題與中英切換                                                                                                                                               |
| `frontend-routing`         | 開發頁只在開發模式註冊且不經過守門                                                                                                                                                 | `/dev/health`、`/dev/gallery` 免守門；`/dev/tabs` 經守門並畫在外殼內；`/` 與未註冊路徑不導向 `/dev/health`                                                             |
| `frontend-routing`         | 正式建置含登入相關頁面且不含開發頁與測試替身                                                                                                                                       | 正式建置的樹搖後不含 `/dev/` 字串與夾具頁；路由模組的 `import.meta.env.DEV` 分支與 `lazy` 頁面區塊仍被剪除（v7 的匯入形式不得讓它們漏進 bundle）                       |
| `auth-guard`               | 畫面判定完成前不顯示任何頁面內容                                                                                                                                                   | 守門期間只畫底色                                                                                                                                                       |
| `auth-guard`               | 未登入的訪客被帶回登入頁                                                                                                                                                           | 取代紀錄導向（上一頁不是被擋的頁）                                                                                                                                     |
| `auth-guard`               | 已登入的人不會看到只給未登入的人的頁面                                                                                                                                             | 取代紀錄導向 `LANDING_PATH`；設定密碼連結在守門前不被頁面讀取                                                                                                          |
| `auth-guard`               | 根路徑與不存在的路徑依登入狀態導向                                                                                                                                                 | `/` 與萬用字元的導向                                                                                                                                                   |
| `auth-guard`               | 守門查詢失敗時當成未登入                                                                                                                                                           | 導向登入頁                                                                                                                                                             |
| `auth-guard`               | 驗證連結落地頁、Google 回程頁、換 Email 驗證連結落地頁不經過守門                                                                                                                   | 三條路由維持在守門之外                                                                                                                                                 |
| `auth-guard`               | 管理頁守門（使用者管理、角色設定僅系統管理員）                                                                                                                                     | 非管理員取代紀錄導向 `LANDING_PATH`、頁面不掛載、不送請求（定義在 `auth-guard` 與使用者管理、角色設定相關 capability，實際 Requirement 名稱由 sd 與 planner 盤點確認） |
| `app-shell-sidebar`        | 每頁只有一個目前位置；導覽項依系統角色顯示；系統管理次選單；從側欄進入使用者管理頁／角色設定頁；沒有任務角色時從側欄進入被擋下                                                     | 側欄目前位置由路由 `handle.navKey`、`adminSubKey` 判定；連結導覽行為不變                                                                                               |
| `workspace-tabs`           | 開啟頁籤依同一性規則去重並插在作用中頁籤右邊；切換頁籤時由網址還原檢視狀態與捲動位置；帶修飾鍵或非左鍵的點擊交給瀏覽器；頁面種類由各頁宣告；頁面進不去時只移除這次到達才新開的頁籤 | 頁籤邏輯依賴 `useMatches` 讀路由 `handle.workspaceTab`、`useNavigationType`（區分 POP／PUSH／REPLACE）與 `useLocation`；行為須與 v6 逐一相同                           |
| `component-gallery`        | 元件展示頁的返回連結                                                                                                                                                               | 展示頁在 Router 內以 `Link` 返回；測試經 `renderGallery()` 以 `MemoryRouter` 包住                                                                                      |
| `frontend-code-boundaries` | 前端依賴方向（F1 至 F5）                                                                                                                                                           | 套件匯入只改來源，不得讓 `features/`、`pages/`、`components/` 的依賴方向反轉                                                                                           |

另需維持的非 Requirement 行為（來自 `frontend/src/app/router.tsx` 現況，非業務規格）：

- `AppRoot` 包住所有路由，使其工作階段檢查標記的壽命長於外殼。
- 路由 `handle` 的內容（`navKey`、`adminSubKey`、`roleIndicator`、`workspaceTab`、`shortcutGroups`）原樣被消費。
- 開發模式 `lazy` 路由回傳 `{ Component }`；正式建置該分支被剪除。
- URL 查詢參數即檢視狀態（任務列表、使用者管理的列表參數，經 `useSearchParams`）；變更參數的歷史寫法（push 或 replace）須與 v6 一致。
- 部署：`frontend/nginx.conf` 把未知路徑落回單頁殼，由路由解析；遷移後仍是單頁應用（無伺服器端渲染）。

## 跨模組依賴

- **相依的前置工作**：#1036（間接相依升版）已設為 blocked-by，兩者都改 `pnpm-lock.yaml`；本單開始時須確認其已合併、不產生鎖檔衝突。
- **會被後續工作依賴**：
  - #730 任務列表之後新增的路由、任務層授權共用單（#1019）與 #1012 都動前端共用層，與本單不能並行（issue 留言 2026-12-10）。
  - #839 併入後的觸發條件：登入後回原頁等由網址參數決定的導向，須建立在 v7 之上。
- **共用層牽動範圍**（依 AGENTS.md Dispatch，動共用層的單不與其他產品單並行）：`frontend/src/app/`（router、外殼、頁籤）、`frontend/src/features/app-shell/`、`frontend/src/components/`（含 `app-shell/`、`blocked-screen`、`ui/content-tabs`）、`frontend/src/lib/route-paths`。
- **跨 feature**：`features/auth`（守門、登入、註冊、密碼重設、信箱驗證、Google 回調）、`features/admin`、`features/account-profile`、`features/dashboard`、`features/task-management`、`pages/*`、`pages/dev-*` 皆匯入路由套件；測試輔助（`render-*.test-helper.tsx`、`render-gallery.test-helper.tsx`）也須同步，否則大量測試失敗。
- **文件與設定耦合**：`architecture.mdx`、ADR-005 D1、`frontend-agent-rules.mdx`、`openspec/config.yaml`、`frontend-routes.mdx`、`pnpm-workspace.yaml`、`.github/workflows/ci.yml` 的 `dependency-audit` 註解、`.claude/agents/frontend-developer.md` 與 `.claude/agents/ui-ux.md` 的版本字樣、`.notecraft/components/architecture-container-view.tsx` 與 `frontend/nginx.conf` 的註解提到 React Router（是否屬本單文件範圍見待決問題 6）。
- **既有 capability 的關係**：本單預期不新增 capability；是否需要 spec delta（例如在 `frontend-routing` 補一條「路由套件版本」不屬業務 Requirement）見待決問題 7。
- **共用資料**：無資料層或 API 異動；`frontend/src/api/generated` 不應有漂移。

## 需求矛盾

| #   | 矛盾                                                                                                                                                                                                          | 來源                                                                                                                                                   |
| :-- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :----------------------------------------------------------------------------------------------------------------------------------------------------- |
| C1  | 多份常駐文件與規劃規則把「React Router v6」寫成現行選型，與本單目標（v7）不一致；`architecture.mdx` 決策紀錄 2026-12-02 還寫「前端 `pnpm audit` 不留任何豁免」為被取代的選項，升級後須轉為現況                | `docs/development/architecture.mdx` §技術選型、§部署與維運；ADR-005 D1；`frontend-agent-rules.mdx` 版本與框架列；`openspec/config.yaml` ui-design 規則 |
| C2  | `frontend-agent-rules.mdx` 決策紀錄 2026-11-10 寫「React Router v6 與 TanStack Query 不在這次範圍，沿用」，ADR-005 D1 寫「沒有記錄比較過其他選項」；升級是否要在 ADR 補新決策或只改版本字樣，兩份文件沒有交代 | `docs/development/adr/005-frontend-architecture.mdx` D1；`docs/development/rules/frontend-agent-rules.mdx` 決策紀錄                                    |

沒有發現 `docs/specs/` 與 `openspec/specs/` 之間關於路由行為的矛盾。

## 待決問題

| #   | 問題                                                                                                                                                                                                                                                                                                                                                                                                     | 影響                                                                                                                                                                                                                                                     | 狀態 |
| :-- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 1   | 升到 v7 後沿用現行的程式化路由物件（`createBrowserRouter` 加 `RouterProvider`，v7 稱 data mode），還是改用宣告式（`BrowserRouter`）或框架模式（Vite 外掛、檔案式路由）？現況是 data mode，且守門、`handle`、`lazy` 都依賴它（來源：`frontend/src/app/router.tsx`；v7 三種模式為套件官方分法）。                                                                                                          | 決定遷移範圍大小與風險；改框架模式會動建置設定、路由組織與 `import.meta.env.DEV` 剪除機制，並牽動 `frontend-routing` 的「正式建置不含開發頁」；改宣告式會失去 `useMatches`，頁籤與側欄判定須重寫。影響 sd 的 system-design、planner 的 design 與 tasks。 | 待決 |
| 2   | v7 的 `future` 旗標（v6.30 起的 `v7_*` 旗標）與 v7 預設改變的行為（相對路徑解析、`startTransition` 包狀態更新、`fetcher` 持久性、`splat` 相對路徑等），遷移時要全部採用 v7 預設，還是對有風險的項目保留舊行為？現況沒有設定 `future`（來源：原始碼搜尋無相關設定）。                                                                                                                                     | `startTransition` 改變導向後的渲染時機，可能影響「守門判定前只畫底色」「頁籤切換還原捲動位置」與測試的同步假設；相對路徑解析可能影響 `navigate`、`Link` 的相對寫法。影響 `auth-guard`、`workspace-tabs` 的 Scenario 驗證與 tasks 的測試任務。            | 待決 |
| 3   | v7 的套件結構是單一 `react-router`（含 DOM 匯出），`react-router-dom` 只留相容轉出。要全面改匯入 `react-router`、並從 `frontend/package.json` 移除 `react-router-dom`，還是保留 `react-router-dom` 7？（來源：issue #881 任務項目寫「`react-router-dom` → `react-router`」。）                                                                                                                           | 決定約 70 個檔案是否機械式改匯入來源，以及相依清單；若保留兩者會留下重複來源，與 frontend-agent-rules 的單一來源精神是否衝突需判斷。影響 tasks 的改動檔案清單。                                                                                          | 待決 |
| 4   | v7 要求的最低 React、Node 版本與本專案（React 19、Node 26 以上）是否相容，以及是否需要處理 peer dependency 或建置目標的警告？                                                                                                                                                                                                                                                                            | 若不相容，須先升其他相依，與 #1036 的範圍重疊。影響本單的相依順序與 blocked-by。                                                                                                                                                                         | 待決 |
| 5   | 路由 `handle` 的型別目前是未收窄的 `unknown`（`handle: unknown` 被 `readWorkspaceTabDeclaration` 等函式收窄）；v7 對 `useMatches` 回傳型別與 `RouteObject` 的型別若有變動，是否借此機會調整，還是只做最小改動以通過 typecheck（Hard Rule 7 禁 `any`）？                                                                                                                                                  | 影響型別檢查通過的方式與改動範圍，不影響行為。影響 sd 與 tasks。                                                                                                                                                                                         | 待決 |
| 6   | 文件同步範圍：issue 任務項目列出 `architecture.mdx` 技術選型與決策紀錄、`openspec/config.yaml` ui-design 規則；但 ADR-005 D1、`frontend-agent-rules.mdx`（版本列與決策紀錄）、`frontend-routes.mdx`、`.claude/agents/frontend-developer.md`、`.claude/agents/ui-ux.md` 也寫了版本字樣。哪些納入本單（來源：`rg "React Router"` 的結果）？ADR 與規則文件是改版本字樣還是新增一筆決策紀錄（對應矛盾 C2）？ | 決定本 PR 的文件改動範圍與 `technical-writer` 任務；`.claude/agents/` 屬工具設定，是否在本單改須維護者確認。影響 tasks 與 design-reviewer 的檢查範圍。                                                                                                   | 待決 |
| 7   | 是否需要 spec delta？遷移不改行為，既有 `frontend-routing`、`auth-guard`、`workspace-tabs` 的 Scenario 應原封通過；但「路由套件為 v7」若要成為可測契約（例如驗收以 `pnpm audit` 通過為準），該寫進哪個 capability，還是只用 tasks 的驗收指令表達？                                                                                                                                                       | 決定 specs 產物是否為空變更（schema 要求至少一個 delta 時須有替代做法）、acceptance 覆蓋表如何寫。影響 planner 的 specs 與 acceptance-verifier。                                                                                                         | 待決 |
| 8   | 驗收「e2e 全過」要涵蓋哪些旅程？現有 e2e 是否已涵蓋三種導向（未登入被擋、已登入離開僅限未登入頁、非管理員被擋離管理頁）與頁籤還原？沒有涵蓋的，由本單補，還是接受以單元與整合測試為證？                                                                                                                                                                                                                  | 決定測試任務量與驗收證據；若補 e2e，動到 `e2e/` 並影響 CI 時間。影響 tasks 與 acceptance.md 的覆蓋表。                                                                                                                                                   | 待決 |
| 9   | `dependency-audit` 豁免移除的時點：同一個 PR 內與升級一起移除（issue 任務項目的做法），或依賴 #1036 先合併後再移除？豁免移除後若 `pnpm audit --prod --audit-level high` 因其他公告失敗，本單的處理邊界在哪（不得新增其他豁免，來源：`pnpm-workspace.yaml` 註解）？                                                                                                                                       | 決定 CI 是否能在 PR 上全綠，以及本單是否被其他公告阻擋。影響 tasks 順序與合併條件。                                                                                                                                                                      | 待決 |
| 10  | 因為使用者可見行為不得改變，v7 升級可能帶來的細微差異（如瀏覽器標題更新時機、捲動還原、焦點管理、`replace` 導向是否多一筆歷史紀錄）要以哪些 Scenario 作為「行為未變」的證據？（來源：`frontend-routing`、`auth-guard`、`workspace-tabs`、`app-shell-sidebar` 現有 Scenario。）                                                                                                                           | 決定 acceptance-verifier 的驗證範圍與是否需要新增回歸測試；影響 acceptance.md 與 tasks。                                                                                                                                                                 | 待決 |

## 參考檔案

- `openspec/config.yaml`（context、rules、operations）
- `AGENTS.md`（Hard Rules、Development Workflow、Dispatch）
- `docs/development/architecture.mdx`（§技術選型、§部署與維運、決策紀錄）
- `docs/development/adr/005-frontend-architecture.mdx`（D1）
- `docs/development/rules/frontend-agent-rules.mdx`
- `docs/diagrams/architecture/frontend-routes.mdx`
- `openspec/specs/frontend-routing/spec.md`、`auth-guard/spec.md`、`app-shell-sidebar/spec.md`、`workspace-tabs/spec.md`、`component-gallery/spec.md`、`frontend-code-boundaries/spec.md`
- `frontend/src/app/router.tsx`、`app.tsx`、`app-root.tsx`、`app-shell-layout.tsx`、`workspace-tabs/use-workspace-tabs.ts`
- `frontend/src/features/auth/route-guards.tsx`
- `frontend/package.json`、`pnpm-workspace.yaml`、`pnpm-lock.yaml`、`.github/workflows/ci.yml`（`dependency-audit`）、`frontend/nginx.conf`
- Issue #881 與其留言、GHSA-x8j4-g9rr-8j87
