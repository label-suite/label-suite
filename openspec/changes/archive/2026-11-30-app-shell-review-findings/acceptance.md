## 驗收：app-shell-review-findings

結論：**通過**

驗收對象：PR #859（issue #852）、分支 `refactor/app-shell-review-findings`、head `5b4d6851`（code review 與文件審查都沒有阻擋項，審查修正已提交）。本次驗收只寫這份報告，沒有改產品程式、測試或規劃產出。

- 驗收日：2026-11-30；本機 Node v22.23.3（`package.json` 要求 >=26，pnpm 會出 engine 警告；CI 用 26，以下 CI 結果為準）；Docker 可用，PostgreSQL 16 以本機容器跑
- 本 change `skip_specs: true`，沒有 spec delta。驗收依據是 `design.md`、`system-design.md` 的「行為不變」主張，以及規格頁 07-02、07-01 上本次完成的 9 列驗收標準
- E2E 一律在替代 port 上跑本機堆疊：`E2E_BASE_URL=http://localhost:5183 E2E_API_URL=http://localhost:8010`（主 checkout 占用 5173／8000）。Playwright 自己起後端與 Vite 開發伺服器，用新的 SQLite 檔，真實登入

### 證據來源與代號

| 代號     | 內容                                                                                                                            | 指令                                                                                                                                                                      |
| :------- | :------------------------------------------------------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| E2E `RD` | `e2e/app-shell/workspace-tabs.spec.ts` 的 `on the real dashboard (no fixture page)` 區塊（第 1233 行起），9 支，不造訪 `/dev/*` | `E2E_BASE_URL=http://localhost:5183 E2E_API_URL=http://localhost:8010 pnpm --filter e2e exec playwright test app-shell/workspace-tabs.spec.ts -g "on the real dashboard"` |
| E2E 全套 | 根目錄 `e2e/` 全部 spec（含夾具頁 `/dev/tabs` 上的既有頁籤旅程）                                                                | `E2E_BASE_URL=http://localhost:5183 E2E_API_URL=http://localhost:8010 pnpm --filter e2e exec playwright test`                                                             |
| VT       | `frontend/` 的 Vitest                                                                                                           | `pnpm --filter frontend test`                                                                                                                                             |
| PT       | `backend/` 的 pytest                                                                                                            | `cd backend && uv run pytest`（PostgreSQL 輪加 `TEST_DATABASE_URL`）                                                                                                      |
| CK       | CHECK 條件文字在 6b3ccd53（改前）與 HEAD 的 model 上逐字比對，以及 PostgreSQL 目錄裡實際的約束定義                              | 見 §行為不變的證據                                                                                                                                                        |

### Scenario 結果

本 change 沒有 spec delta，下表是規格頁上本次完成的 9 列。測試標題以 `[NN-NN-Snn]` 開頭，後面接的名稱與規格頁 ID 欄旁的 Scenario 名稱一字不差（`pnpm check:scenarios` 以 ID 對上，9 列都是 `covered`、位置 `e2e`）。

| Scenario                                 | 對應的規格書驗收標準（Given → When → Then）                                                                                                                     | 證據                                                                                                                                                                                                                                                                                                  | 結果 |
| :--------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 07-02-S30 重開剛關閉的頁籤               | 剛關閉一個頁籤 → 點「重開剛關閉的」→ 那個頁籤重新開啟，和關閉前是同一頁                                                                                         | `RD` 第 1234 行：關掉唯一的「儀表板」→ 空狀態 → 總覽「重開剛關閉的」→ 頁籤「儀表板」作用中、網址 `/dashboard/dashboard`、標題 h1「儀表板」畫出、空狀態的「回儀表板」消失。殘留風險見 §殘留風險 1；補位的單元測試 `close-all-reopen.test.ts`「重開剛關閉的頁籤: the closed URL comes back active」通過 | 通過 |
| 07-02-S34 清單空時不能重開               | 最近關閉的清單是空的 → 展開總覽選單 → 「重開剛關閉的」停用                                                                                                      | `RD` 第 1250 行：新登入（清單必為空）展開總覽，按鈕 `toBeDisabled()`                                                                                                                                                                                                                                  | 通過 |
| 07-02-S38 全部關閉後沒有頁籤時顯示空狀態 | 桌機、已開頁籤都沒有未儲存變更 → 點「全部關閉」→ 頁籤列寫「沒有開啟的頁籤」；內容區同一句、「從左側選單開啟一個頁面，它會出現在這裡。」與「回儀表板」；網址不變 | `RD` 第 1259 行：1280×800，`expectEmptyState` 逐句斷言頁籤列與內容區文案、「回儀表板」按鈕、`page.url()` 與關閉前相同；儀表板 h1 消失                                                                                                                                                                 | 通過 |
| 07-02-S39 空狀態點回儀表板               | 沒有頁籤、內容區顯示空狀態 → 點「回儀表板」→ 開啟儀表板的頁籤，空狀態消失                                                                                       | `RD` 第 1271 行：點「回儀表板」→ 頁籤「儀表板」作用中、頁面畫出；頁籤列不再寫「沒有開啟的頁籤」，「回儀表板」消失                                                                                                                                                                                     | 通過 |
| 07-02-S40 空狀態重新整理依網址重開       | 沒有頁籤、網址停在關閉前那一頁 → 重新整理 → 依網址重新開回那一頁的頁籤                                                                                          | `RD` 第 1284 行：全部關閉後網址仍為 `/dashboard/dashboard`，`page.reload()` → 頁籤「儀表板」作用中、頁面畫出、空狀態消失。殘留風險見 §殘留風險 1；`reconcile-location.test.ts`「opens a new tab when the URL is not open (空狀態重新整理依網址重開)」通過                                             | 通過 |
| 07-02-S50 按 Alt+Shift+T 重開            | 最近關閉的清單非空、焦點不在可輸入的地方 → 按 `Alt+Shift+T` → 與點「重開剛關閉的」結果相同                                                                      | `RD` 第 1300 行：關掉「儀表板」，把焦點移到 `document.body` 並 poll 確認，按 `Alt+Shift+KeyT` → 結果與 S30 相同的斷言組。殘留風險同 S30；`app-shell-layout.tabs.test.tsx`「Alt+W 關閉作用中頁籤…; 按 Alt+Shift+T 重開」通過                                                                           | 通過 |
| 07-02-S53 輸入框內不攔截關閉鍵           | 焦點在輸入框 → 按 `Alt+W` → 照常輸入字元，沒有關閉頁籤                                                                                                          | `RD` 第 1319 行：焦點在總覽選單的「篩選頁籤」combobox，`window` keydown 記錄 `defaultPrevented` 為 `[false]`（Playwright 按住 Alt 不送字元，這是「照常輸入」的代理證據，design D8）；焦點仍在輸入框，頁籤仍是「儀表板」且作用中                                                                       | 通過 |
| 07-02-S54 輸入框內不攔截重開鍵           | 焦點在輸入框 → 按 `Alt+Shift+T` → 照常輸入字元，沒有重開頁籤                                                                                                    | `RD` 第 1335 行：先關掉「儀表板」讓清單非空（「重開剛關閉的」可按），焦點在「篩選頁籤」，按 `Alt+Shift+KeyT` → `defaultPrevented` 為 `[false]`、焦點不動、頁籤數仍為 0、「重開剛關閉的」仍可按（沒有被消耗）                                                                                          | 通過 |
| 07-01-S64 關閉後沒有任何工作頁籤         | 只剩一個頁籤且作用中 → 關閉它 → 頁籤列寫「沒有開啟的頁籤」，內容區同一句、說明句與「回儀表板」，網址不變，沒有焦點要移動                                        | `RD` 第 1354 行：`expectEmptyState` 同 S38，另 poll 斷言焦點不在頁籤列內                                                                                                                                                                                                                              | 通過 |

`RD` 單獨跑：`10 passed (14.8s)`（setup 1 + 9）。E2E 全套：`232 passed (3.0m)`，退出碼 0，9 支在全套裡也都通過（第 194–202 號）。

**行為不變的證據（重構項 1–5）**

| 項目                                    | 主張（design／system-design）                                    | 驗證                                                                                                                                                                                                                                                                                                                                                        | 結果 |
| :-------------------------------------- | :--------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| D1 路由位址集中                         | 四個新常數字面不變，非測試檔只剩 `lib/route-paths.ts` 有位址字面 | 在 `frontend/src` 非測試、非 `api/generated` 檔搜六個位址字面（`/dashboard/dashboard`、`/task-management/task-list`、`/dataset/dataset-analysis-list`、`/admin/user-management`、`/admin/role-settings`、`/account/profile`）：每個都只命中 `frontend/src/lib/route-paths.ts`；`lib/route-paths.test.ts` 通過                                               | 通過 |
| D2 任務角色一份                         | `TASK_ROLES`／`TaskRole` 只在 `lib/task-roles`；入口仍只收兩值   | 除 `lib/task-roles.ts` 外沒有任務角色的字串聯集型別（`sidebar-nav-model.ts` 第 94、132 行是執行期比較，不是型別）；`annotationEntryHref("project_leader")` 的 `@ts-expect-error` 在 `pnpm --filter frontend typecheck` 下成立（多餘的 expect-error 會讓 `tsc -b` 失敗，退出碼 0）                                                                           | 通過 |
| D3／D4 後端常數推導、CHECK 文字逐字不變 | 三條 CHECK 的條件文字、`ROLE_TYPES`、兩組固定格鍵前後相同        | CK：用同一支腳本分別在 `git archive 6b3ccd53 app` 與 HEAD 上印出 `User`、`AdminRolePermission` 全部 CHECK 的 `str(sqltext)` 與三個常數，`diff` 結果 **IDENTICAL**；新測試 `test_check_constraints_match_migrations.py` 4 passed；PostgreSQL 由 migration 建出的三條約束與 model 語意一致（見下）；`alembic check` 回「No new upgrade operations detected.」 | 通過 |
| D5 `isRecord` 一支                      | 全 repo 只剩 `lib/type-guards.ts` 宣告                           | 搜 `function isRecord`／`const isRecord`（`frontend/src`、`e2e`）：只有 `frontend/src/lib/type-guards.ts:12`；`lib/type-guards.test.ts`（含 `readRouteDeclaration([[]])`、`shortcutGroupsFor([[]])`）通過                                                                                                                                                   | 通過 |
| D6 掛載取焦                             | 只在掛載當下取焦；原檔刪除；攔阻畫面與儀表板四區塊共用           | `features/dashboard/use-focus-on-mount.ts` 不存在；`@/lib/use-focus-on-mount` 由四個儀表板區塊與 `components/blocked-screen.tsx` 匯入；`lib/use-focus-on-mount.test.tsx` 三案例與 `components/blocked-screen.test.tsx` 通過（`vitest run src/lib/ … blocked-screen.test.tsx`：14 檔、281 測試全過）                                                         | 通過 |
| D7 改名與 `ToastVariant`                | store 那支改名 `useWorkspaceTabsSnapshot`，`app/` 那支名稱不變   | `export function useWorkspaceTabs` 只剩 `app/workspace-tabs/use-workspace-tabs.ts:152`；`useWorkspaceTabsSnapshot` 在 `features/app-shell/workspace-tabs/store.ts:73`；typecheck 與全部 VT 通過                                                                                                                                                             | 通過 |
| 沒有可見行為改變                        | 不改端點、畫面、文案、路由                                       | 契約漂移 0（§DoD）；E2E 全套 232 passed（夾具頁上的頁籤旅程、側欄、儀表板、登入等既有斷言都沒改）；正式建置 `frontend/dist/assets/*.js` 裡 `/dev/tabs` 出現 0 次                                                                                                                                                                                            | 通過 |

PostgreSQL 由 migration 建出的約束（`pg_get_constraintdef`）：

```text
ck_users_role_allowed|CHECK (((role)::text = ANY ((ARRAY['user'::character varying, 'super_admin'::character varying])::text[])))
ck_admin_role_permission_role_type_allowed|CHECK (((role_type)::text = ANY ((ARRAY['system'::character varying, 'task'::character varying])::text[])))
ck_admin_role_permission_fixed_cells|CHECK (((((role_type)::text <> 'system'::text) OR ((permission_key)::text <> ALL ((ARRAY['admin.user_management.view'::character varying, 'admin.user_management.manage'::character varying, 'admin.role_settings.view'::character varying, 'admin.role_settings.manage'::character varying, 'admin.platform_overview.view'::character varying])::text[])) OR (allowed = ((role_key)::text = 'super_admin'::text))) AND (((permission_key)::text <> 'dashboard.view'::text) OR allowed)))
```

HEAD 上 model 的條件文字（與 6b3ccd53 逐字相同）：

```text
ck_users_role_allowed | role IN ('user', 'super_admin')
ck_admin_role_permission_fixed_cells | (role_type <> 'system' OR permission_key NOT IN ('admin.user_management.view', 'admin.user_management.manage', 'admin.role_settings.view', 'admin.role_settings.manage', 'admin.platform_overview.view') OR allowed = (role_key = 'super_admin')) AND (permission_key NOT IN ('dashboard.view') OR allowed)
ck_admin_role_permission_role_type_allowed | role_type IN ('system', 'task')
ROLE_TYPES ('system', 'task')
ADMIN ('admin.user_management.view', 'admin.user_management.manage', 'admin.role_settings.view', 'admin.role_settings.manage', 'admin.platform_overview.view')
ALWAYS ('dashboard.view',)
```

### spec 沒描述但實作出現的行為

無。前五項是內部整理，第六項只加測試。

### 規格頁驗收標準覆蓋

本張範圍是 Issue #852 第 6 項的 36 列（07-02 的 32 列、07-01 的 4 列）；07-01、07-02 其他各列不在本 change 範圍，狀態沿用 `2026-11-30-scenario-ids-rollout/acceptance.md` 與已有的移交清單，本次沒有變動。

`pnpm check:scenarios --page 07-01,07-02 --expand` 摘要（本次）：

```text
07-01  73 scenarios  covered 38  partial 0  exempt 3  unmatched 32  undetermined 0
07-02  84 scenarios  covered 20  partial 0  exempt 24  unmatched 40  undetermined 0
check-scenario-coverage: 72 finding(s) shown of 1775
```

72 筆 finding 全部是 `UNMATCHED`，沒有 `EXPIRED` 或 `ISSUE_MISSING`；本次完成的 9 列都不在其中。07-02 的 24 列 exempt 與 07-01 的 3 列 exempt，就是本次 `scenario-ledger.json` 新增的 27 筆 `status: "moved"`（以 `--json` 逐列核對）。剩下的 07-02 40 列與 07-01 32 列 `UNMATCHED` 是 scenario-ids-rollout 時已記錄、已有真實頁面接手的列，不屬本張。接手 issue #730、#763、#777、#737、#782 在驗收當下都是 OPEN（`gh issue view`）。

| 規格頁 | 驗收標準（Scenario 名稱）                  | 去處                      | 本次驗到哪裡／說明                                                                          |
| :----- | :----------------------------------------- | :------------------------ | :------------------------------------------------------------------------------------------ |
| 07-02  | 07-02-S30 重開剛關閉的頁籤                 | 已驗證                    | `RD`；單一頁籤的限制見殘留風險 1                                                            |
| 07-02  | 07-02-S34 清單空時不能重開                 | 已驗證                    | `RD`                                                                                        |
| 07-02  | 07-02-S38 全部關閉後沒有頁籤時顯示空狀態   | 已驗證                    | `RD`                                                                                        |
| 07-02  | 07-02-S39 空狀態點回儀表板                 | 已驗證                    | `RD`                                                                                        |
| 07-02  | 07-02-S40 空狀態重新整理依網址重開         | 已驗證                    | `RD`；殘留風險 1（clarification Q3）                                                        |
| 07-02  | 07-02-S50 按 Alt+Shift+T 重開              | 已驗證                    | `RD`；殘留風險 1                                                                            |
| 07-02  | 07-02-S53 輸入框內不攔截關閉鍵             | 已驗證                    | `RD`（`defaultPrevented` 代理「照常輸入」，殘留風險 2）                                     |
| 07-02  | 07-02-S54 輸入框內不攔截重開鍵             | 已驗證                    | `RD`（同上）                                                                                |
| 07-01  | 07-01-S64 關閉後沒有任何工作頁籤           | 已驗證                    | `RD`                                                                                        |
| 07-02  | 07-02-S21 重新整理後頁籤還在               | clarification 移出 → #730 | 需要兩個以上不同的真實頁籤（Q1）                                                            |
| 07-02  | 07-02-S22 另開瀏覽器分頁從空白開始         | clarification 移出 → #730 | 同上                                                                                        |
| 07-02  | 07-02-S31 重開依後關的先出                 | clarification 移出 → #730 | 同上                                                                                        |
| 07-02  | 07-02-S32 最近關閉的清單滿了丟最舊         | clarification 移出 → #730 | 同上                                                                                        |
| 07-02  | 07-02-S33 重開撞到已開的頁籤               | clarification 移出 → #730 | 單一頁籤上「切到那個頁籤」必然成立（Q1）                                                    |
| 07-02  | 07-02-S37 全部關閉後可以逐一重開           | clarification 移出 → #730 | 需要多個真實頁籤（Q1）                                                                      |
| 07-02  | 07-02-S43 總覽選單的篩選                   | clarification 移出 → #730 | 同上                                                                                        |
| 07-02  | 07-02-S45 總覽選單不比對網址參數           | clarification 移出 → #730 | 同上                                                                                        |
| 07-02  | 07-02-S46 點總覽選單的項目切換頁籤         | clarification 移出 → #730 | 同上                                                                                        |
| 07-02  | 07-02-S47 總覽按鈕不隨頁籤列捲動           | clarification 移出 → #730 | 同上                                                                                        |
| 07-02  | 07-02-S48 Alt 加數字切換頁籤               | clarification 移出 → #730 | 同上                                                                                        |
| 07-02  | 07-02-S49 修飾鍵改變字元時仍能切換         | clarification 移出 → #730 | 同上                                                                                        |
| 07-02  | 07-02-S51 Alt+W 關閉作用中頁籤             | clarification 移出 → #730 | 同上                                                                                        |
| 07-02  | 07-02-S52 輸入框內不攔截數字鍵             | clarification 移出 → #730 | 只有一個頁籤時「沒有切換」不可能失敗（Q3）                                                  |
| 07-02  | 07-02-S68 小螢幕點選單切換頁籤             | clarification 移出 → #730 | 需要多個真實頁籤（Q1）                                                                      |
| 07-02  | 07-02-S69 小螢幕開滿頁籤不需左右滑動       | clarification 移出 → #730 | 同上                                                                                        |
| 07-02  | 07-02-S71 頁籤上按 Enter 才切換            | clarification 移出 → #730 | 同上                                                                                        |
| 07-02  | 07-02-S76 選單內 Enter 切換                | clarification 移出 → #730 | 同上                                                                                        |
| 07-02  | 07-02-S81 不提供分割畫面                   | clarification 移出 → #730 | 同上                                                                                        |
| 07-01  | 07-01-S60 關閉作用中的頁籤後焦點移動       | clarification 移出 → #730 | 同上                                                                                        |
| 07-01  | 07-01-S61 關閉最右側的作用中頁籤後焦點移動 | clarification 移出 → #730 | 同上                                                                                        |
| 07-01  | 07-01-S62 關閉非作用中的頁籤不動焦點       | clarification 移出 → #730 | 同上                                                                                        |
| 07-02  | 07-02-S23 登出後下一位從空白開始           | clarification 移出 → #763 | 要驗「看不到任務名稱」，需要標題帶任務名稱的真實頁籤（Q3）                                  |
| 07-02  | 07-02-S24 登入狀態失效後頁籤清空           | clarification 移出 → #763 | 同上                                                                                        |
| 07-02  | 07-02-S36 全部關閉後焦點落在被跳過的       | clarification 移出 → #777 | 需要會回報未儲存變更的真實頁（Q2）                                                          |
| 07-02  | 07-02-S61 資料匯入與版本沒有小標籤         | clarification 移出 → #737 | 需要資料匯入與版本的頁籤（Q2）                                                              |
| 07-02  | 07-02-S64 英文介面的小標籤                 | clarification 移出 → #777 | 七種小標籤分屬 #777、#763、#782，由最後落地者接手；ledger 先記 #777，移交清單三張都寫（Q2） |

合計 9＋22＋2＋1＋1＋1＝36，每列都有去處。

### Decision Table

頁籤只是使用者自己的瀏覽器狀態（PRD §權限矩陣「07 共用介面」`R／E (o)`），沒有任何角色差異，也沒有任務成員身分的端點；本 change 沒有新增或修改端點。

| #   | 系統角色   | 任務成員身分 | 動作                                       | 資料狀態                                | 輸入                                 | 預期                             | 證據                                                                                                                              | 自動化               |
| :-- | :--------- | :----------- | :----------------------------------------- | :-------------------------------------- | :----------------------------------- | :------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------- | :------------------- |
| 1   | 平台成員   | 無           | 關閉唯一頁籤                               | 一個作用中頁籤（儀表板）                | 點 ×                                 | 空狀態、網址不變、焦點不在頁籤列 | `RD` S64                                                                                                                          | 是                   |
| 2   | 平台成員   | 無           | 全部關閉                                   | 都沒有未儲存變更                        | 總覽「全部關閉」                     | 空狀態、網址不變                 | `RD` S38                                                                                                                          | 是                   |
| 3   | 平台成員   | 無           | 重開                                       | 清單非空                                | 總覽「重開剛關閉的」                 | 頁籤回來、作用中、同一頁         | `RD` S30                                                                                                                          | 是                   |
| 4   | 平台成員   | 無           | 重開                                       | 清單空（邊界）                          | 展開總覽                             | 按鈕停用                         | `RD` S34                                                                                                                          | 是                   |
| 5   | 平台成員   | 無           | 重開                                       | 清單非空、焦點在 body                   | `Alt+Shift+T`                        | 同 #3                            | `RD` S50                                                                                                                          | 是                   |
| 6   | 平台成員   | 無           | 重開                                       | 清單非空、焦點在輸入框                  | `Alt+Shift+T`                        | 不攔截、頁籤數不變、清單不被消耗 | `RD` S54                                                                                                                          | 是                   |
| 7   | 平台成員   | 無           | 關閉                                       | 一個頁籤、焦點在輸入框                  | `Alt+W`                              | 不攔截、頁籤不動                 | `RD` S53                                                                                                                          | 是                   |
| 8   | 平台成員   | 無           | 回儀表板                                   | 空狀態                                  | 點「回儀表板」                       | 儀表板頁籤、空狀態消失           | `RD` S39                                                                                                                          | 是                   |
| 9   | 平台成員   | 無           | 重新整理                                   | 空狀態、網址停在 `/dashboard/dashboard` | F5                                   | 依網址開回儀表板                 | `RD` S40                                                                                                                          | 是                   |
| 10  | 系統管理員 | 無           | 同 #1–#9                                   | 同上                                    | 同上                                 | 與平台成員相同（頁籤不分角色）   | 夾具頁上的既有頁籤旅程（E2E 全套）；`RD` 只用平台成員                                                                             | 部分（見殘留風險 3） |
| 11  | 未登入     | —            | 開登入頁                                   | —                                       | —                                    | 沒有頁籤列                       | E2E 全套「每一頁都看得到頁籤列」                                                                                                  | 是                   |
| 12  | 後端資料層 | —            | 寫入 `users.role`／`admin_role_permission` | 值在／不在允許清單、固定格違規          | 合法、非法、`allowed=false` 的固定格 | 非法值被 CHECK 擋下，合法值寫入  | PT 兩輪（含 `test_role_outside_the_allowed_values_is_rejected`、role-permission-matrix 固定格回歸、「角色種類只能是系統或任務」） | 是                   |

### Hard Rule 必驗項

| 規則               | 怎麼驗的                                                                                                                                                                                                                                                                                                   | 結果                           |
| :----------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------- |
| 5 任務設定驅動     | 不適用：本 change 不碰任務類型、`input_type` 或 `outputs[]`。`TaskRole` 是任務成員身分（三個角色），不是任務類型；`lib/task-roles` 只放值與型別，沒有依任務類型分支。既有任務類型相關測試在 VT／PT 全綠                                                                                                    | 通過（不適用，既有防線未退步） |
| 6 測試集答案不外露 | 不適用：沒有新增或修改任何回傳資料的端點或畫面（`openapi.json` 重新匯出 0 差異）。既有防線以全綠確認沒有退步：E2E「標記員的頁籤資料取不到作答內容」（第 1063 行）與「the tab layer sends no request, fails none, logs no error and keeps no credential in storage」（第 1140 行）在全套中通過；PT 兩輪全綠 | 通過（不適用，既有防線未退步） |

端點授權常駐文件（`endpoint-authorization.mdx`）：本 change 沒有端點異動，也沒有改它；不需比對。

### DoD

| 項目                     | 指令                                                                                                                                                                                                                                                         | 結果                                                                                                                                                                                                                                                                                   |
| :----------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 9 列 Scenario            | 見 §Scenario 結果                                                                                                                                                                                                                                            | 通過：9/9                                                                                                                                                                                                                                                                              |
| 覆蓋表每列有去處         | 見 §規格頁驗收標準覆蓋                                                                                                                                                                                                                                       | 通過：36/36                                                                                                                                                                                                                                                                            |
| 前端 lint                | `pnpm --filter frontend lint`（`eslint . --max-warnings 0`）                                                                                                                                                                                                 | 通過：退出碼 0                                                                                                                                                                                                                                                                         |
| 前端型別                 | `pnpm --filter frontend typecheck`（`tsc -b`）                                                                                                                                                                                                               | 通過：退出碼 0                                                                                                                                                                                                                                                                         |
| 前端測試                 | `pnpm --filter frontend test`                                                                                                                                                                                                                                | 通過：`Test Files  109 passed (109)`、`Tests  1520 passed (1520)`                                                                                                                                                                                                                      |
| 前端建置                 | `pnpm --filter frontend build`                                                                                                                                                                                                                               | 通過：`✓ built in 787ms`（只有既有的 chunk 大小提示）；`dist` 內 `/dev/tabs` 0 次                                                                                                                                                                                                      |
| 元件重用                 | `node scripts/check-component-reuse.mjs .`                                                                                                                                                                                                                   | 通過：`PASS: 元件重用檢查通過（允許清單 0 列）`                                                                                                                                                                                                                                        |
| E2E 靜態與型別           | `pnpm --filter e2e test:static`；`cd e2e && pnpm exec tsc --noEmit -p tsconfig.json`                                                                                                                                                                         | 通過：26/26；tsc 退出碼 0                                                                                                                                                                                                                                                              |
| E2E 9 列                 | 見代號 `RD`                                                                                                                                                                                                                                                  | 通過：`10 passed (14.8s)`                                                                                                                                                                                                                                                              |
| E2E 全套                 | 見代號「E2E 全套」                                                                                                                                                                                                                                           | 通過：`232 passed (3.0m)`，退出碼 0，第一次就全綠                                                                                                                                                                                                                                      |
| 新區塊不造訪 `/dev/*`    | 從 `on the real dashboard (no fixture page)` 到檔尾搜 `/dev/`                                                                                                                                                                                                | 通過：0 筆                                                                                                                                                                                                                                                                             |
| 後端 import 契約         | `cd backend && uv run lint-imports`                                                                                                                                                                                                                          | 通過：`Contracts: 11 kept, 0 broken.`                                                                                                                                                                                                                                                  |
| 後端型別                 | `uv run mypy --strict app`                                                                                                                                                                                                                                   | 通過：`Success: no issues found in 67 source files`                                                                                                                                                                                                                                    |
| 後端 ruff                | `uv run ruff check .`；`uv run ruff format --check .`                                                                                                                                                                                                        | 通過：`All checks passed!`；`207 files already formatted`                                                                                                                                                                                                                              |
| CHECK 文字單元測試       | `uv run pytest -q tests/unit/test_check_constraints_match_migrations.py`                                                                                                                                                                                     | 通過：`4 passed`                                                                                                                                                                                                                                                                       |
| 後端 SQLite              | `cd backend && uv run pytest -q -rs`                                                                                                                                                                                                                         | 通過：`1886 passed, 5 skipped`；5 個 skip 都是 `needs TEST_DATABASE_URL (PostgreSQL)`（`test_db_comments_postgres.py:31`、`test_health.py:170`、`test_health.py:320` ×3），照設計                                                                                                      |
| 後端 PostgreSQL          | `postgres:16` 容器（本機 55432），`TEST_DATABASE_URL=postgresql+asyncpg://postgres:…@localhost:55432/postgres uv run pytest -q -rs`                                                                                                                          | 通過：`1891 passed`，0 skipped                                                                                                                                                                                                                                                         |
| Alembic（SQLite）        | `SQLITE_PATH=<暫存檔>`：`alembic upgrade head` → `downgrade base` → `upgrade head`                                                                                                                                                                           | 通過：退出碼 0／0／0，`alembic current` 為 `93afc46933b9 (head)`                                                                                                                                                                                                                       |
| Alembic（PostgreSQL）    | 同一個容器另開空資料庫 `alembic852`，設 `DATABASE_URL`，同三步；再跑 `alembic check`                                                                                                                                                                         | 通過：退出碼 0／0／0，`93afc46933b9 (head)`；`alembic check`：`No new upgrade operations detected.`；容器已停止並自動移除                                                                                                                                                              |
| 契約漂移                 | `cd backend && uv run python -m app.scripts.export_openapi`；`pnpm --filter frontend api:generate`；`git diff --exit-code -- backend/openapi.json docs/diagrams/architecture/api.openapi.json frontend/src/api/generated`；`git status --porcelain` 同三路徑 | 通過：產生退出碼 0、diff 退出碼 0、porcelain 0 行；與 `api-contract.md`「本次無變更」一致                                                                                                                                                                                              |
| 對照報告                 | `pnpm check:scenarios --page 07-01,07-02 --expand`                                                                                                                                                                                                           | 通過：見 §規格頁驗收標準覆蓋；9 列 `covered`，27 列 `exempt`，沒有 `EXPIRED`／`ISSUE_MISSING`                                                                                                                                                                                          |
| `check:specs`            | `pnpm check:specs`；`pnpm check:specs --base 6b3ccd53`                                                                                                                                                                                                       | 通過：`check-specs: docs OK`，兩次退出碼 0                                                                                                                                                                                                                                             |
| 引用檢查                 | `node scripts/check-citations.mjs --strict`                                                                                                                                                                                                                  | 通過：`171 documents, 2635 citations: 2061 verified, 0 unverified … 0 errors`                                                                                                                                                                                                          |
| scripts 測試             | `pnpm test:scripts`                                                                                                                                                                                                                                          | 通過：`# tests 813`、`# pass 813`、`# fail 0`                                                                                                                                                                                                                                          |
| 文件站建置               | 依 tasks 1.1 不在 worktree 跑 NoteCraft；以 PR #859 CI `docs-site` 為證                                                                                                                                                                                      | 通過（CI `docs-site` pass）                                                                                                                                                                                                                                                            |
| 文件同步                 | `docs/diagrams/architecture/frontend-routes.mdx` 目錄樹 `lib/` 列、分層表 `api/`、`lib/` 列與決策紀錄 2026-11-30 列                                                                                                                                          | 通過：寫入 `route-paths` 新收的四個位址與兩值入口角色、`task-roles`、`type-guards`、`use-focus-on-mount`；其他常駐文件依 design D9 不改                                                                                                                                                |
| PR CI（head `5b4d6851`） | `gh pr checks 859`                                                                                                                                                                                                                                           | api-contract、backend-postgres、backend-sqlite、changes、commit-messages、compose、coverage、dependency-audit、docs-site、e2e、format、frontend、hooks ×3、scenario-coverage、semgrep、specs 全部 pass；scripts-tests 兩項依變更路徑 skipping（本機 `pnpm test:scripts` 813/813 補上） |
| 工作區                   | `git status --short`；`git stash list`                                                                                                                                                                                                                       | 驗收前後工作區都乾淨（本報告除外）；stash 只有既有的 `feat/agent-hook-wiring` 一筆，本次沒有新增                                                                                                                                                                                       |

### 殘留風險（非阻擋）

1. **07-02-S30、S40、S50 只能用單一儀表板頁籤驗**：被重開或依網址開回的頁籤剛好也是落點 `/dashboard/dashboard`，所以這三支 e2e 擋不住「不看清單／不看網址、一律開落點」這類錯誤（clarification Q3、design §Risks）。補位的單元測試都通過：`frontend/src/features/app-shell/workspace-tabs/close-all-reopen.test.ts`「重開剛關閉的頁籤: the closed URL comes back active」（S30、S50）、`reconcile-location.test.ts`「opens a new tab when the URL is not open (空狀態重新整理依網址重開)」（S40）、`frontend/src/app/app-shell-layout.tabs.test.tsx`「Alt+W 關閉作用中頁籤…; 按 Alt+Shift+T 重開」（S50）；夾具頁上的多頁籤 e2e 也在全套中通過。等 #730 有第二種真實頁面時，多頁籤的列會在那裡重驗。e2e 註解已寫出這項限制（`RD` 第 1235、1285、1301 行）
2. **07-02-S53、S54 的「照常輸入字元」以 `defaultPrevented === false` 代理**：Playwright 按住 Alt 時不送出字元，無法直接斷言字元進了輸入框（design D8）。人工驗收步驟 5 用真鍵盤補看一次
3. **9 支 `RD` 都用平台成員帳號**：系統管理員走同一套頁籤程式碼，PRD 上 07 共用介面不分角色，夾具頁上的既有旅程有系統管理員的路徑；本次沒有用系統管理員重跑 `RD`
4. **既有的不穩測試，與本 change 無關**：`frontend/src/features/auth/reset-password-view.test.tsx`「受邀者開啟可用連結看到設定密碼文案: title, button and subtitle switch after the check」在 `findByRole` 之後立刻檢查 `document.title`，偶爾讀到舊標題。CI run 46263966544（`feat/scenario-coverage`、`f49750f4`，2026-11-29，早於本 change）曾失敗：`Expected: "Label Suite — 設定密碼"`、`Received: "Label Suite — 重設密碼"`。本 change 沒有碰 `features/auth/`；本次本機前端測試 1520/1520 與 PR CI `frontend` 都通過
5. **07-02-S64 的 ledger 豁免先記在 #777**：#777、#763、#782 中不是接手者卻先關閉的那張，要在自己的 PR 裡把 `scenario-ledger.json` 中 07-02-S64 的 `issue` 改指向還開著的一張，否則豁免會變成 `EXPIRED`（design §Risks；ops 寫移交清單時三張都附上這句）

### 人工驗收步驟（留作紀錄）

1. **啟動**（Lite 層，**不要**設 `DATABASE_URL`；開兩個終端機，都從 repo 根目錄開始）
   - 第一次才需要：`pnpm install`，`cd backend && uv sync`
   - 後端：`cd backend && uv run alembic upgrade head && CORS_ALLOWED_ORIGINS=http://localhost:5173 uv run uvicorn app.main:create_app --factory --port 8000`。位址是 **`http://localhost:8000`**；`curl http://localhost:8000/api/v1/health` 應回 200
   - 前端：`VITE_API_BASE_URL=http://localhost:8000 pnpm --filter frontend dev`，網址是 **`http://localhost:5173`**
   - 5173／8000 被占用時（本次驗收就是這樣），改用 `--port 8010` 與 `CORS_ALLOWED_ORIGINS=http://localhost:5183`，前端 `VITE_API_BASE_URL=http://localhost:8010 pnpm --filter frontend dev --port 5183`，網址 `http://localhost:5183`
   - 一定要用 `localhost` 開，不要用 `127.0.0.1` 或區網 IP：`__Host-` cookie 只在 HTTPS 或 `localhost` 存得進瀏覽器
   - 只想重跑自動化：`E2E_BASE_URL=http://localhost:5183 E2E_API_URL=http://localhost:8010 pnpm --filter e2e exec playwright test app-shell/workspace-tabs.spec.ts -g "on the real dashboard"`（Playwright 會自己起前後端，不必先做上面兩步）
2. **用什麼身分登入**
   - 平台成員：`cd backend && PYTHONPATH=. uv run python ../e2e/shared/account_db.py add --email member@example.com --name 王小明`，再從標準輸入打一組密碼（至少 8 字，含大寫、小寫與數字）
   - 系統管理員（選做，對照殘留風險 3）：`cd backend && uv run python -m app.scripts.create_seeder --email admin@example.com --name 系統管理員`，依提示輸入兩次密碼
   - 密碼只有你知道，不寫進任何檔案
3. **要點開哪幾個畫面**：桌機寬度（至少 1280px）開 `http://localhost:5173/account/login` 登入 → 落在 `/dashboard/dashboard`。全程**不要**開 `/dev/*`
4. **每一步預期看到什麼**
   - 登入後：主要內容區上方的「工作頁籤」列恰一個頁籤「儀表板」，是作用中的；最右端是總覽按鈕「已開啟 1 頁」
   - 點總覽按鈕：選單裡「重開剛關閉的」是**灰的、點不下去**（S34）
   - 點選單裡的「全部關閉」：頁籤列寫「沒有開啟的頁籤」；內容區顯示同一句標題、「從左側選單開啟一個頁面，它會出現在這裡。」與「回儀表板」按鈕；**網址列仍是 `/dashboard/dashboard`**（S38）
   - 這時按 F5：儀表板頁籤重新出現，空狀態不見（S40）
   - 再全部關閉一次，點內容區的「回儀表板」：儀表板頁籤出現、作用中，空狀態不見（S39）
   - 滑到「儀表板」頁籤上按它的 ×：同樣的空狀態，網址不變；沒有焦點跳到別的頁籤（頁籤列上已經沒有頁籤可以接焦點）（07-01-S64）
   - 開總覽，「重開剛關閉的」這時可按；點它：儀表板頁籤回來、作用中、頁面畫出（S30）
   - 再關掉「儀表板」，點一下內容區空白處讓焦點離開按鈕，按 `Alt+Shift+T`（Mac 是 `Option+Shift+T`）：結果同上一步（S50）
5. **刻意要試的失敗路徑**
   - 開總覽，點進「篩選頁籤」輸入框，按 `Alt+W`：輸入框照常收到按鍵（macOS 上會打出一個特殊符號，例如 `∑`；Windows／Linux 依鍵盤配置可能沒有字元），**頁籤沒有被關掉**，焦點還在輸入框（S53）
   - 關掉「儀表板」讓「重開剛關閉的」可按，再點進「篩選頁籤」按 `Alt+Shift+T`：輸入框照常收到按鍵（macOS 上是 `ˇ` 之類的符號），**頁籤沒有重開**，「重開剛關閉的」仍可按（S54）
   - 以系統管理員重做第 4 步：結果應完全相同（頁籤不分角色）
   - 開 DevTools › Network，做完上面所有操作：開、關、重開頁籤時沒有任何 `/api/` 請求；Console 沒有紅字
6. **收尾**：兩個終端機都按 Ctrl-C。SQLite 資料在 `backend/data/label_suite.db`（預設位置）；要清掉這次建的帳號，就刪掉這個檔案再跑 `uv run alembic upgrade head`，這會清掉本機所有資料，**請先確認**。頁籤資料存在瀏覽器分頁的 `sessionStorage`，關掉分頁就沒了

### 缺陷

無。

### 待處理

無。所有移出列的接手 issue（#730、#763、#777、#737、#782）都已存在且為 OPEN；`ops` 歸檔時依 `tasks.md` §Workflow follow-up 寫入各張的「從 #852 移交的驗收」清單。
