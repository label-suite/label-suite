# Tasks

本份依據 `clarification.md`（Q1–Q7、P1–P3、「交給後續產出」）與 `design.md`（D1–D10）。本 change 不帶 spec delta（`skip_specs: true`），沒有 API 異動，也沒有資料模型異動，所以沒有 `[@dba]` task；dba 對 CHECK SQL 沒變的確認，寫在 2.1 的驗證裡。各組驗收的依據是 `system-design.md` 各節的「行為不變的證據」，以及 9 列驗收標準。

分三組（clarification Q4），每組各自提交、各自 build，依序執行：前端整理 → 後端常數 → e2e。前兩組改的檔案沒有交集，第 3 組在第 1 組完成後的前端上跑。指令都在 repo 根目錄執行；用 pnpm 與 uv，不用 npm install 或 pip install。

## 1. 前端整理（路由位址、任務角色、型別守衛、同名 hook、掛載取焦）

- [x] 1.1 在 `frontend/src/lib/route-paths.ts` 新增 `DATASET_ANALYSIS_LIST_HREF`、`USER_MANAGEMENT_HREF`、`ROLE_SETTINGS_HREF`、`PROFILE_HREF`，字面與目前 `features/app-shell/sidebar-nav-model.ts` 的四個本地常數相同。三個產品程式使用端與一支測試跟著改：
  - `features/app-shell/sidebar-nav-model.ts` 刪掉四個本地常數，改匯入共用常數；`ANNOTATION_HREF` 留在原處。
  - `app/app-shell-layout.tsx` 的 `profileHref` 改用 `PROFILE_HREF`。
  - `pages/dev-gallery/blocked-section.tsx` 寫死的 `"/dashboard/dashboard"` 改用既有的 `DASHBOARD_HREF`。
  - `lib/route-paths.test.ts`「names …」那條補上四個新常數的字面。

  `docs/diagrams/architecture/frontend-routes.mdx` 在同一個 task 一起改：
  - 目錄樹的 `lib/` 列加上 `task-roles`、`type-guards`、`use-focus-on-mount`。
  - 分層表的 `api/`、`lib/` 列，把 `lib/route-paths` 的說明改寫成也收資料集分析、使用者管理、角色設定、個人設定四個位址與兩值的入口角色清單，並寫出三個新模組各收什麼。
  - 照常駐文件四條寫法約束：正文只寫現況，不寫 issue 編號；決策紀錄加一列。
  - 這份文件的內容寫的是整組完成後的樣子，與 1.2–1.5 一起提交。

  驗證：
  - `lib/route-paths.test.ts` 與 `sidebar-nav-model.test.ts` 通過。
  - 在 `frontend/src` 的非測試檔搜這四個位址字面，只剩 `lib/route-paths.ts`。
  - `pnpm check:specs` 與 `node scripts/check-citations.mjs --strict` 通過。不要在 worktree 跑 `notecraftapp build`，它會污染共用的 `~/.notecraft` 快取；文件站建置以 CI 的 `docs-site` job 為準。
  - 依據：design D1、D9；clarification Q7、P3。[@frontend-developer]

- [x] 1.2 新增 `frontend/src/lib/task-roles.ts`，內容為 `TASK_ROLES = ["project_leader", "reviewer", "annotator"] as const` 與 `TaskRole`，只放值與型別，並寫 `lib/task-roles.test.ts`，驗值與順序。使用端跟著改：
  - `features/app-shell/task-role-source.ts` 刪掉第 19 行的本地宣告，改從 `@/lib/task-roles` 匯入，不再轉出；`features/app-shell/index.ts` 拿掉 `type TaskRole`。
  - `features/app-shell/sidebar-nav-model.ts` 與 `sidebar-nav-model.test.ts` 的 `TaskRole` 改從 `@/lib/task-roles` 匯入（`TaskRoleAnswer` 仍從 `./task-role-source` 匯入）。
  - `features/dashboard/dashboard-view.ts` 刪掉 `TaskRoleName` 改匯入，第 10–14 行原本寫「因 F1 而複製」的註解，改成「型別取自 `lib/task-roles`，狀態形狀仍在本地宣告」。
  - `lib/route-paths.ts` 改成 `ANNOTATION_ENTRY_ROLES = ["annotator", "reviewer"] as const satisfies readonly TaskRole[]`，`AnnotationEntryRole` 由這個清單推出。
  - `dashboard-view.test.ts` 第 6 行寫在行內的角色聯集改用 `TaskRole`。
  - `lib/route-paths.test.ts` 加 `// @ts-expect-error`，確認 `annotationEntryHref("project_leader")` 編譯不過。

  驗證：上述測試與 `pnpm --filter frontend typecheck` 通過；`frontend/src`（不含 `api/generated`）在 `lib/task-roles.ts` 以外，沒有由任務角色名稱（`project_leader`、`reviewer`、`annotator`）組成的字串字面聯集型別。`features/dashboard/action-entry-section.tsx` 的 `key: "leader" | "annotator" | "reviewer"` 是行動入口卡的鍵，不是任務角色，不在此列（design D2；clarification Q5）。[@frontend-developer]

- [x] 1.3 新增 `frontend/src/lib/type-guards.ts`，`isRecord` 排除陣列。以下各處刪掉自己的副本改匯入它：
  - `features/app-shell/route-declaration.ts`、`shortcut-registry.ts`、`workspace-tabs/serialization.ts`、`workspace-tabs/declaration.ts`、`api/envelope.ts`
  - 測試檔 `features/app-shell/workspace-tabs/store.test.ts`、`lib/i18n/locales.test.ts`

  新增 `lib/type-guards.test.ts`：一般物件為真；`null`、陣列、字串、數字為假；`readRouteDeclaration([[]])` 為 `null`；`shortcutGroupsFor([[]])` 只有 Global 組。

  驗證：新測試與上述模組既有的測試原封通過；全 repo 搜 `isRecord` 的函式宣告，只剩 `lib/type-guards.ts`（design D5；clarification Q6）。[@frontend-developer]

- [x] 1.4 改名與改用既有型別：
  - `features/app-shell/workspace-tabs/store.ts` 的 `useWorkspaceTabs` 改名為 `useWorkspaceTabsSnapshot`，`features/app-shell/index.ts` 同步。
  - `app/workspace-tabs/use-workspace-tabs.ts` 拿掉 `as useWorkspaceTabsSnapshot` 別名，它自己的 `useWorkspaceTabs` 不改。
  - `features/app-shell/toast-store.ts` 的 `ToastRequest.variant` 改用 `import type { ToastVariant } from "@/components/ui/toast"`。

  驗證：workspace-tabs 的 store 測試與 `components/ui/toast.test.tsx` 原封通過；`pnpm --filter frontend typecheck` 通過（design D7）。[@frontend-developer]

- [x] 1.5 把 `features/dashboard/use-focus-on-mount.ts` 搬到 `frontend/src/lib/use-focus-on-mount.ts`，語意維持只在掛載當下讀 `enabled`，原檔刪除。使用端跟著改：
  - `features/dashboard` 四個區塊元件（`action-entry-section.tsx`、`dashboard-skeleton.tsx`、`platform-user-stats.tsx`、`dashboard-load-error.tsx`）改匯入 `@/lib/use-focus-on-mount`。
  - `components/blocked-screen.tsx` 的 `useRef` 加 `useEffect` 換成 `useFocusOnMount<HTMLHeadingElement>(focusOnMount)`。

  新增 `lib/use-focus-on-mount.test.tsx`，三個案例：掛載時 `enabled` 為真就取焦；為假就不取焦；掛載後由假改真不取焦。

  驗證：新測試通過；儀表板四個區塊的焦點測試與 `components/blocked-screen.test.tsx`（「moves focus to the title on arrival」「leaves focus where it was when focusOnMount is false」）原封通過（design D6；clarification Q6）。[@frontend-developer]

- [x] 1.6 跑整組的前端檢查：`pnpm --filter frontend lint`（含 boundaries）、`pnpm --filter frontend typecheck`、`pnpm --filter frontend test`、`pnpm --filter frontend build`、`node scripts/check-component-reuse.mjs .`。另外跑契約漂移指令：`pnpm --filter frontend api:generate && git diff --exit-code -- frontend/src/api/generated && test -z "$(git status --porcelain -- frontend/src/api/generated)"`，必須沒有差異。全數通過後提交這一組（`system-design.md` §行為不變的證據（前端））。[@frontend-developer]

## 2. 後端常數改由 core 推導

- [ ] 2.1 依 TDD 順序：先寫 CHECK 文字比對測試，在未修改的 models 上跑過，再改常數。

  第一步，新增 `backend/tests/unit/test_check_constraints_match_migrations.py`：
  - 用 `ast` 解析 `alembic/versions/20261126_1844_7bf0f909ce8f_create_account_tables.py` 與 `20261127_1427_4180e5b4471c_create_admin_permission_tables.py` 的原始碼，不 import 它們。
  - 找出 `name` 為 `op.f("ck_users_role_allowed")`、`op.f("ck_admin_role_permission_role_type_allowed")`、`op.f("ck_admin_role_permission_fixed_cells")` 的 `sa.CheckConstraint` 呼叫，取第一個位置參數。字串常數直接用；如果是名稱（`FIXED_CELLS_CHECK`），就找同檔模組層級的同名賦值，用 `ast.literal_eval` 取值。
  - 找不到呼叫或賦值時，測試失敗。測試裡不另寫三句的字面。
  - 斷言 `User.__table__`、`AdminRolePermission.__table__` 上三條 CHECK 的 `str(constraint.sqltext)` 與讀出的值逐字相同。
  - 另斷言 `set(SYSTEM_ROLES) == set(get_args(SystemRole))`。
  - 在未修改的 models 上執行 `cd backend && uv run pytest tests/unit/test_check_constraints_match_migrations.py`，必須通過。

  第二步，改兩個 models：
  - `backend/app/modules/account/models.py`：手抄的 `SYSTEM_ROLES` 改成 `from app.core.permissions import SYSTEM_ROLES`，並從 `__all__` 移除。
  - `backend/app/modules/admin/models.py`：`ROLE_TYPES = get_args(PermissionLayer)`；`ADMIN_PERMISSION_KEYS` 依登錄表順序取 `spec.fixed == {"user": False, "super_admin": True}` 的鍵；`ALWAYS_ALLOWED_PERMISSION_KEYS` 取 `fixed` 不是空的、而且值全為 `True` 的鍵。
  - `app/core/` 與 `alembic/versions/` 不改。

  驗證：
  - 第一步的測試在改常數後仍然通過。
  - dba 確認：三條約束的條件文字與 migration 逐字相同，也與 `system-design.md` §行為不變的證據（後端）的三列一致。資料模型沒有異動，不改字典與 ER，不需要 `pnpm check:er`。
  - `cd backend && uv run lint-imports` 11 條契約全數 KEPT，不新增 `ignore_imports`。
  - `uv run mypy --strict app`、`uv run ruff check . && uv run ruff format --check .` 通過。
  - SQLite（`uv run pytest`）與 PostgreSQL（`TEST_DATABASE_URL=… uv run pytest`，0 skipped）兩輪都通過，包括 `role-permission-matrix` 的固定格回歸、`database-migration` 的「角色種類只能是系統或任務」、`test_account_schema.py` 的 `test_role_outside_the_allowed_values_is_rejected`。
  - 回報時附 SQLite 那輪的 skipped 數。
  - 依據：design D3、D4；clarification Q4。[@backend-developer]

- [ ] 2.2 重新產生 openapi.json 與前端型別，並確認與 api-contract 一致：`cd backend && uv run python -m app.scripts.export_openapi`，接著 `pnpm --filter frontend api:generate`。`backend/openapi.json`、`docs/diagrams/architecture/api.openapi.json`、`frontend/src/api/generated` 的 `git diff --exit-code` 與 `git status --porcelain` 都必須沒有輸出，符合 `api-contract.md`「本次無 API 變更」。全數通過後提交這一組。[@backend-developer]

## 3. 真實儀表板上的 9 列 e2e

- [ ] 3.1 在 `e2e/app-shell/workspace-tabs.spec.ts` 新增 `test.describe("on the real dashboard (no fixture page)")`，加入 9 支測試。規則：
  - 每支標題以 ID 開頭：`[07-02-S30]`、`[07-02-S34]`、`[07-02-S38]`、`[07-02-S39]`、`[07-02-S40]`、`[07-02-S50]`、`[07-02-S53]`、`[07-02-S54]`、`[07-01-S64]`。
  - 沿用同檔既有的 `signIn`、`tabBar`、`tab`、`openOverview`、`closeTab`、`expectTitles` 等輔助函式。
  - 每支測試用 `createAccount()` 建自己的帳號。
  - 整段不造訪 `/dev/*`，不新增種子資料或測試替身。
  - 各列的 Given、When 與「為什麼 Then 會失敗」照 `system-design.md` §本 change 在單一儀表板頁籤上完成（9 列）；S53、S54 另外斷言 `window` keydown 的 `event.defaultPrevented` 為 `false`。
  - 夾具頁上的既有測試保留，不加前綴。

  驗證：`pnpm --filter e2e test` 與 `pnpm --filter e2e test:static` 通過；新 describe 區塊內沒有 `/dev/` 字串（design D8；clarification Q1、Q3）。[@frontend-developer]

- [ ] 3.2 確認對照結果：
  - `pnpm check:scenarios --page 07-02 --expand` 的 `UNMATCHED` 不再列出 S30、S34、S38、S39、S40、S50、S53、S54。
  - `--page 07-01 --expand` 不再列出 S64。
  - 移交的 27 列，以 `scenario-ledger.json` 的 `moved` 豁免顯示（不出現 `EXPIRED`、`ISSUE_MISSING`）。

  `pnpm check:specs` 通過後提交這一組（clarification Q2、「移出本次的驗收標準」）。[@frontend-developer]

## Workflow follow-up

- 三組完成且工作區乾淨後，交 `code-reviewer` 審查；修正由寫那組程式的角色另開 commit。
- `acceptance-verifier` 寫 `acceptance.md`：
  - 「規格頁驗收標準覆蓋」表列出本次完成的 9 列（07-02-S30、S34、S38、S39、S40、S50、S53、S54；07-01-S64），以及標為「clarification 移出 → #N」的 27 列，去處照 `clarification.md`「移出本次的驗收標準」。
  - 記錄 07-02-S40 的殘留風險：擋不住「不看網址、一律開落點」，由 `reconcile-location.test.ts` 覆蓋。
  - 附人工驗收步驟。
- `ops` 執行 `/opsx:archive`（`skip_specs: true`，不同步主規格），在合併前把「從 #852 移交的驗收」清單寫進接手 issue 本文：
  - #730：22 列
  - #763：07-02-S23、S24、S64
  - #777：07-02-S36、S64
  - #737：07-02-S61
  - #782：07-02-S64

  主 session 在合併前核對覆蓋表上每個 `#N` 都有對應清單。

- 07-02-S64 的 ledger 豁免目前指向 #777。#777、#763、#782 中，不是接手者卻先關閉的那張，要在自己的 PR 裡把 `scenario-ledger.json` 中 07-02-S64 的 `issue` 改指向一張還開著的，避免豁免變成 `EXPIRED`。ops 寫移交清單時，要在三張的清單裡都附上這句（design §Risks）。

- 主 session 把 Issue #852 第 6 項的完成標準改成「本次完成的 9 列不再列為沒對到，其餘 27 列已寫進接手 issue」，並在 #766 留言提醒任務角色列舉的銜接（design D10）。
