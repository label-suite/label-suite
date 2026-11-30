# Proposal

## Why

Epic #713（E2 共用介面外殼）收尾的架構審查找到 5 條重複與新舊寫法並存：路由位址、任務角色型別、後端系統角色與固定權限格、物件型別守衛、同名 hook 與「掛載時取得焦點」各有兩到五份。審查結論沒有 Critical 或 High，但 #766 換成真實的任務角色來源時，手抄的幾份值會在沒人發現的情況下對不上。另外，07-02 有 32 列、07-01 有 4 列的驗收標準先前只在 `/dev/tabs` 夾具頁上驗過，scenario-ids-rollout 的 clarification Q6 判定夾具頁不算完整驗證，這 36 列在對照報告上一直是沒對到，也沒有接手 issue。維護者 2026-11-30 決定把它們併進 #852（來源：Issue #852 §工作項目、§附註；`system-analysis.md` §範圍）。

## What Changes

前 5 項是行為不變的整理，第 6 項只加測試。沒有 **BREAKING** 變更：沒有新增或修改端點、schema、資料表、migration、畫面、路由、文案或權限，`ui-design.md` 與 `api-contract.md` 都寫「本次無變更」。

1. **路由位址收進同一處**：個人設定、資料集分析、使用者管理、角色設定四個位址從側欄模型搬進 `lib/route-paths`；外殼版面寫死的個人設定位址與開發展示頁寫死的儀表板位址改用共用常數，位址字面不變。全 repo 搜尋後確認沒有其他重複的登入後位址，範圍不擴大（`system-design.md` §元件清單（前端）第 1 列；sa 待決問題 7）。
2. **任務角色型別收成一份**：新增 `lib/task-roles`，放 `TASK_ROLES` 與 `TaskRole`，外殼的任務角色來源與儀表板的版面判斷都改用它。依 `lib/route-paths` 的先例放在 `lib/`，不修改 frontend-agent-rules F1。標記入口仍然只接受標記員與審核員：入口用的兩值清單改成從共用型別取出的子集，`annotationEntryHref("project_leader")` 還是型別錯誤，不放寬 07-01 Q15、Q18 的邊界（`system-design.md` 第 2、2a 列；sa 待決問題 4、5）。
3. **後端系統角色與固定權限格只留一份來源**：`account`、`admin` 兩個模組的 `models.py` 不再手抄系統角色清單、角色層清單與兩組固定格的鍵，改從 `app.core.permissions` 匯入或推導。已部署 migration 裡的凍結字面不動。三條 CHECK 的條件文字前後逐字相同，已實測；另補一支單元測試，逐字比對 model 與 migration 的條件文字（`system-design.md` §行為不變的證據（後端））。
4. **物件型別守衛收成一支**：新增 `lib/type-guards`，其中的 `isRecord` 排除陣列，取代產品程式的五份和測試檔的兩份。原本接受陣列的兩支，在每個呼叫點收到陣列時走的分支都跟收到非物件時一樣，所以對所有實際可能出現的值，結果都不變（`system-design.md` §兩處語意選擇）。
5. **同名與同行為只留一份**：store 那支 `useWorkspaceTabs` 改名為 `useWorkspaceTabsSnapshot`；外殼通知的變體型別改用 `components/ui/toast` 既有的 `ToastVariant`；「掛載時取得焦點」搬到 `lib/use-focus-on-mount`，攔阻畫面與儀表板共用。共用版本只在掛載當下取一次焦點（儀表板現有的語意）。攔阻畫面目前兩個使用端在掛載後都不會改參數，所以結果不變（`system-design.md` 第 4–6 列、§兩處語意選擇）。
6. **36 列補真實頁面 e2e**：其中 9 列在本 change 用單一儀表板頁籤完成，測試標題帶 `[NN-NN-Snn]` 前綴，而且整段不造訪 `/dev/*`。其餘 27 列移交接手 issue（見下節）。夾具頁上的既有測試保留，不加前綴（`system-design.md` §真實頁面 e2e 的列分類）。

### 本次完成的驗收標準（9 列）

07-02-S30、S34、S38、S39、S40、S50、S53、S54；07-01-S64。

07-02-S40 有一項殘留風險。網址 `/dashboard/dashboard` 本身就是落點，所以這列擋不住「不看網址、一律開落點」這類錯誤。依網址判斷的邏輯另有 `reconcile-location.test.ts` 的單元測試覆蓋，本 change 仍把 S40 算作完成（`system-design.md` §技術待決問題 3）。

### 移出本次的驗收標準（27 列）

| 接手 issue                        | ID                                                                                                                                | 理由                                                                                                                                                     |
| :-------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #730（03-01 任務列表）            | 07-02-S21、S22、S31、S32、S33、S37、S43、S45、S46、S47、S48、S49、S51、S52、S68、S69、S71、S76、S81；07-01-S60、S61、S62（22 列） | Given 需要兩個以上不同的頁籤，或 Then 裡有一句在單一頁籤上一定成立（S33「切到那個頁籤」、S52「沒有切換頁籤」）。只差查詢字串的儀表板頁籤不算真實頁面驗證 |
| #763（03-03 任務詳情）            | 07-02-S23、S24                                                                                                                    | Then 要驗「看不到前一位／失效前開過的任務名稱」，需要一個標題帶任務名稱的真實頁籤，任務列表的頁籤沒有任務名稱                                            |
| #777（04-02 標記工作區）          | 07-02-S36                                                                                                                         | 前提「全部關閉跳過未儲存的」需要會回報未儲存變更的真實頁                                                                                                 |
| #737（資料匯入與版本）            | 07-02-S61                                                                                                                         | 需要資料匯入與版本的頁籤                                                                                                                                 |
| #777、#763、#782 中最後落地的那張 | 07-02-S64                                                                                                                         | 七種小標籤分屬三張：`Annotate`、`Review`、`Exception Disposition` 在 #777，`Detail`、`Dry Run RN`、`Official` 在 #763，`Analysis` 在 #782                |

9＋22＋2＋1＋1＋1＝36，跟 Issue #852 第 6 項的 36 個 ID 一一對上。比照 workspace-tabs 的先例：歸檔時由 `ops` 把各列加進接手 issue 本文的移交清單；Issue #852 第 6 項的完成標準改成「本次完成的 9 列不再出現在 `pnpm check:scenarios` 的沒對到清單，其餘 27 列已寫進接手 issue」，由主 session 修改 issue 本文。

## Capabilities

### New Capabilities

無。

### Modified Capabilities

無。

六項都不改 spec 層的行為：

- 第 1、2、4、5 項落在 `frontend-code-boundaries` 既有的分層規則內。
- 第 3 項在 `role-permission-matrix`「固定格不能改」與 `database-migration` 既有 Requirement 下，條件文字逐字不變。
- 第 6 項補的是 `workspace-tabs`、`app-shell-sidebar` 既有 Scenario 的真實頁面驗證，`scenario-coverage` 與 `e2e-testing` 是被使用的一方，本身不改。

因此本 change 不帶 spec delta，`.openspec.yaml` 要設 `skip_specs: true`（理由：重構加補測試，沒有行為變化）。

## 引用的需求來源

- Issue #852 §工作項目 6 條、§附註（殘留風險不列入工作項）
- `AGENTS.md` Hard Rules 5、6；§Pull Requests「One purpose per PR」；§Project Board and Dispatch Size gate（本 issue 不是規格頁實作單，以 36 列計算也低於門檻 75）
- `docs/development/rules/frontend-agent-rules.mdx` F1；`agent-rules.mdx` R1；`backend-agent-rules.mdx` B1、B6
- `docs/diagrams/architecture/frontend-routes.mdx` 目錄樹 `lib/` 列、分層表 `api/`、`lib/` 列
- `docs/specs/00-prd.mdx` §權限矩陣「07 共用介面」`R／E (o)` 與其下說明：頁籤只是使用者自己的狀態，本 change 不涉及權限差異
- 規格 07-02 §業務流程（開啟頁籤、切換頁籤、關閉與重開頁籤）；§驗收標準 S21–S24、S30–S34、S36–S40、S43、S45–S54、S61、S64、S68、S69、S71、S76、S81；§已確認決議 Q16、Q17、Q19
- 規格 07-01 §規格 › 工作頁籤的位置 第 1～4 條；§驗收標準 S60、S61、S62、S64；§已確認決議 Q15、Q18（標記入口只接受兩種角色）
- 規格 06-02 §兩層授權模型：系統角色與任務角色；§固定格不能改；§已確認決議 Q13
- `openspec/changes/archive/2026-11-30-scenario-ids-rollout/clarification.md` Q6；同目錄 `acceptance.md` §07-02、§07-01
- `openspec/changes/archive/2026-11-29-workspace-tabs/acceptance.md` §移交清單（真實頁面再驗）
- `openspec/changes/archive/2026-11-28-dashboard-shell/` design D9（掛載取焦只在掛載當下讀一次）
- 待決問題：`system-analysis.md` 待決問題 1–7；`system-design.md` §技術待決問題 1–4

## 已定的決策

以下由維護者在 2026-11-30 的對話中決定，或是在維護者授權下採用的技術選擇，clarification 照這裡記錄，不再提問：

1. **PR 切法**：一個 change 一張 PR，依「前端整理 → 後端常數 → e2e」分組提交（sa 待決問題 1）。
2. **多頁籤列**：需要多個頁籤的列不用「只差查詢字串的儀表板頁籤」驗證，這種寫法不算真實頁面；這些列移交 #730（sa 待決問題 3）。
3. **S36、S61、S64**：移交給各自的功能單（sa 待決問題 2）。
4. **S23、S24**：交給 #763；**S52** 交給 #730（`system-design.md` 技術待決問題 1、2）。
5. **S40**：在本 change 完成，單元測試覆蓋的部分記為殘留風險（技術待決問題 3）。
6. **`TaskRole` 的位置**：放 `lib/`，依 `lib/route-paths` 的先例，不修改 F1（sa 待決問題 4）。
7. **`isRecord`**：排除陣列（sa 待決問題 6 (i)）。
8. **掛載取焦**：只在掛載當下取一次焦點（sa 待決問題 6 (ii)）。
9. **驗收列的分配**：本 change 完成 9 列，移交 27 列，對象如上表。
10. **#766 的備註**：如果 #766 的 API 契約產生了任務角色列舉（Orval 產物），因為 F1 規定 `lib` 不匯入 `api/`，屆時要決定由 `api/` 那份取代 `lib/task-roles`，或改加型別相等的測試。本 change 不處理，記給 #766（技術待決問題 4）。如果 #766 先合併，第 2 項要以它的型別重新核對。

## 交給 clarification 的不一致

- `ui-design.md` §實作時必須維持不變的外觀與互動寫「收斂後的共用實作必須讓每個呼叫端保留各自現有的時機，不得統一成其中一種」，又說攔阻畫面「參數改變時會再取一次焦點」。這跟上面的決策 8 和 `system-design.md` §兩處語意選擇（統一成只在掛載當下取焦）互相矛盾，屬於要退回 `ui-ux` 修改的明確缺陷。
- `ui-design.md` 把 `frontend-routes.mdx` 的同步歸給 sd 的 `design.md`。依決策，這項在 apply 階段由寫那段程式的前端 task 修改。

## Impact

- **前端**：
  - 新增 `frontend/src/lib/task-roles.ts`、`lib/type-guards.ts`、`lib/use-focus-on-mount.ts`（從 `features/dashboard/use-focus-on-mount.ts` 搬入，原檔刪除）。
  - 修改 `lib/route-paths.ts`、`app/app-shell-layout.tsx`、`app/workspace-tabs/use-workspace-tabs.ts`、`features/app-shell/` 的 `sidebar-nav-model.ts`、`task-role-source.ts`、`route-declaration.ts`、`shortcut-registry.ts`、`toast-store.ts`、`index.ts`、`workspace-tabs/{store,serialization,declaration}.ts`、`features/dashboard/dashboard-view.ts` 與四個區塊元件、`api/envelope.ts`、`components/blocked-screen.tsx`、`pages/dev-gallery/blocked-section.tsx`，以及對應的測試檔。
  - 新增單元測試：`lib/task-roles.test.ts`、`lib/type-guards.test.ts`、`lib/use-focus-on-mount.test.tsx`，並在 `lib/route-paths.test.ts` 補上新常數與 `@ts-expect-error` 檢查。
- **後端**：修改 `backend/app/modules/account/models.py`（`SYSTEM_ROLES` 改為匯入，並從 `__all__` 移除）、`backend/app/modules/admin/models.py`（`ROLE_TYPES`、`ADMIN_PERMISSION_KEYS`、`ALWAYS_ALLOWED_PERMISSION_KEYS` 改為推導）；新增一支逐字比對 CHECK 條件文字的單元測試。`app/core/`、`alembic/versions/` 不動。import-linter 多出 3 條依賴，11 條契約已實測全數 KEPT。
- **e2e**：在 `e2e/app-shell/workspace-tabs.spec.ts` 新增 `on the real dashboard (no fixture page)` 區塊，共 9 支測試，不需要新的種子資料或測試替身。
- **常駐文件**：`docs/diagrams/architecture/frontend-routes.mdx` 目錄樹 `lib/` 列與分層表 `api/`、`lib/` 列，要同步 `route-paths` 新收的內容和新增的三個 `lib/` 模組，在 apply 階段修改。`backend-modules.mdx`、`error-codes.mdx`、`endpoint-authorization.mdx`、資料表字典與 ER 都不改。
- **不影響**：`backend/openapi.json` 與 Orval 產物（已實測位元組相同）、API 契約、資料模型、`docs/specs/`、`docs/specs/00-prd.mdx`、`design/prototype/`。測試集答案不外露不受影響：沒有任何回傳資料的途徑改變。
- **issue 異動**：修改 Issue #852 第 6 項的完成標準（主 session）；歸檔時在 #730、#737、#763、#777、#782 本文加入移交列（`ops`）。

## 不在範圍

- 任何使用者看得到的行為改變。
- Issue #852 §附註的殘留風險：工作頁籤邏輯分在兩個目錄、`require_permission`／`Authorizer` 尚無正式端點使用、`app.state.task_membership_reader` 刻意未設。
- 新增或改動 migration、改動 API 契約、修改 frontend-agent-rules F1。
- `features/auth/paths.ts` 的登入前帳號頁位址（只宣告一次，不算重複）。
- 上表 27 列移交的驗收標準，以及先前已移交給 #730、#738、#759、#763、#777、#782 的 07-02 其他列。
