# Design

## Context

動機見 `proposal.md` §Why。行為以本 change 的 spec delta 為準（新增 `task-list`；修改 `app-shell-sidebar`、`dashboard`、`frontend-routing`、`frontend-i18n`、`component-gallery`、`design-token-mapping`、`api-schema-export`）。後端的元件、類別、序列圖與資料讀取面以 `system-design.md` 為準，前端的路由、元件樹、資料來源、畫面狀態與頁籤行為以 `ui-design.md` 為準，契約以 `api-contract.md` 為準，裁定以 `clarification.md` 為準。本文件只寫那幾份沒寫、或寫了但實作前要定下取捨的部分，引用時寫段落名，不重抄。正文的 Q、D、P 編號指本 change 的 clarification；本文件自己的決策寫成「決策 N」，system-design 的技術待決寫成「sd T2」。

現況與限制：

- #1019 已合併（PR #1029）：`task`、`task_config_version`、`task_membership` 三張表（Alembic revision `c5917723a094`）與 model 在 `backend/app/modules/task/models/`；`router.py`、`schemas.py` 只有模組說明；`repository.py` 有 `TaskMembershipRepository` 與 `active_membership`；`statuses.py` 有 `TaskStatus`、`TASK_STATUSES`；`service/memberships.py` 有 `TaskRoleReader`（`MAX_TASK_IDS` 為 100）。`app/core/authz.py` 有 `Authorizer.task_cells` 與 `TaskCells.allows`。`create_app` 沒有掛 `task` router，`OPENAPI_TAGS` 沒有 `task`。
- 測試工廠 `backend/tests/factories/tasks.py` 的 `DEFAULT_CONFIG` 是 `{"input_type": "single", "outputs": ["sentiment"]}`；`sentiment` 不是輸出類型名單裡的 key。
- 前端已有 `TASK_LIST_HREF`、`use-access-loss.ts`、`BlockedScreen`、`BlockedNotice`（三種擋下說明）、頁籤層的路由宣告與個人設定頁的失權先例（`pages/account-profile/use-profile-tab-marks.ts`）。`frontend/src/app/query-client.ts` 的全站讀取預設已不在視窗回焦與恢復連線時重讀（#1012）。路由用 React Router v6；升級的 #881 暫緩，不擋本單。
- 規格 03-03、03-02 的頁面還沒有路由；前往它們的連結會經「其他路徑」回到儀表板（D7）。
- 檔案大小守 B11（400 計數行，`backend/tests/unit/test_size_limits.py`）；前端守 `code-size-limits`。會讀寫資料庫的測試在 SQLite 與 PostgreSQL 都要跑（B7），PostgreSQL 回合 0 skipped。
- 本單動到前端共用層，依 `AGENTS.md` Dispatch 執行期間不和其他產品單並行。

## Goals / Non-Goals

**Goals:**

- 四個端點與任務列表頁照 spec 交付，Scenario 都有能在本機重跑的測試；既有測試在兩種資料庫照常全綠
- 列表一頁不論幾列，每列兩個布林只多兩次讀取（成員身分一次、矩陣一次）
- 輸出類型的名單、順序與名稱只有後端資料檔一份來源；狀態與標記階段的兩份文字由一個測試守住
- 「檢視任務列表」被關掉的三種時機（新開、切回、停留）與個人設定頁同一套做法

**Non-Goals:**

- 不改 `backend/app/core/`，不建資料表，沒有 migration（D24）
- 不建新增任務與任務詳情的頁面，也不建暫代頁（D7）
- 不改工作頁籤的保存格式與任務名稱的退回規則（D28）
- 不寫稽核紀錄（D10）；不提供復原（規格 03-01 Q7）
- 不為效能預先優化（sd T3）

## Decisions

### 決策 1：每列的兩個布林由 service 一頁算一次，不逐列呼叫授權

依 sd §元件清單 `TaskListService`、§關鍵情境「沒有權限時停在列表」、T6、T9。`TaskListService` 讀完一頁之後，呼叫一次 `TaskRoleReader.active_roles_by_task(db, 這一頁的任務 ID, user_id)` 與一次 `Authorizer.task_cells("task.detail.view", db)`，逐列以 `TaskCells.allows(角色)` 算 `canViewDetail`；`canDelete` 用同一份角色（含 `project_leader`）加狀態算，不讀矩陣（D3）。`TaskRoleReader` 與 service 同在 `task` 模組，直接建構使用，不經 `app.state.task_membership_reader`。`limit` 的上限 100 與 `MAX_TASK_IDS` 由一支 unit 測試綁住（sd T9）。讀成員身分或矩陣失敗時原樣往上傳，整個請求回錯誤外層。

替代方案：

- 逐列呼叫 `Authorizer.authorize`：一頁最多 100 次成員身分與矩陣讀取，而且 `authorize` 在拒絕時丟例外，不適合拿來算布林。
- 讀取失敗時把布林當成 `false`：使用者會以為自己看不了詳情或不能刪，掩蓋故障（api-contract §listTasks 錯誤表最後一列）。
- 在 `Repository.page` 的同一個 `SELECT` 裡 JOIN 成員身分：有效成員的條件會寫成第二份，違反「有效成員的條件只在 `active_membership`」（#1019 決策 3）。

### 決策 2：刪除以一個條件式 `UPDATE` 封存，沒更新到列才重讀判定原因

依 sd §關鍵情境「刪除草稿任務」「刪除前權限失效時先顯示無權限」「不是草稿時刪除被擋下」、§權限檢查點第 4 步、T1。`WHERE` 同時寫「草稿」「未封存」與（非系統管理員時）「`EXISTS active_membership(user_id)` 而且 `task_role = 'project_leader'`」；影響 1 列就 commit、回 `204`；影響 0 列才 `find_for_archive` 重讀任務，再以 `TaskRoleReader.active_roles` 依 api-contract §deleteTask 錯誤表第 6～9 列的順序決定 `404`、`404`、`403`、`409`。`now` 由 Router 以 `utc_now()` 取得後傳入（time 只有一個來源，#998）。

替代方案「先讀任務與角色、判斷通過再 `UPDATE`」：兩個語句之間任務可能被推進或角色被移除，產生「判斷通過、寫入時已不合法」的空檔；條件式 `UPDATE` 讓判斷與寫入在同一個語句。代價是失敗路徑多一次讀取，只在被擋下時發生。

### 決策 3：關鍵字在 Python 展開成集合，SQL 只做名稱比對與兩個 `IN`

依 sd §元件清單 `build_keyword_match`、§關鍵情境「切換語言後用新語言的字搜尋」、T4、T5；D15、D16。純函式 `build_keyword_match(keyword, locale, catalog)` 把關鍵字去頭尾空白、轉小寫，對狀態與標記階段的內部值、該語言的顯示文字（`statuses.py`），以及輸出類型的 key 與該語言的名稱（`OutputTypeCatalog`）逐一做子字串比對，回 `KeywordMatch(pattern, statuses, output_types)`；標記階段命中時以 `statuses_in_stage` 展開成狀態，「未建立清單」命中時加入 `draft`。Repository 只組 `lower(name) LIKE :pattern ESCAPE '\' OR status IN (...) OR <outputs 文字含任一命中 key>`。語言由 Router 解析 `Accept-Language` 後傳入，service 不讀標頭。

替代方案：

- 把各語言的顯示文字存進資料庫或在 SQL 內翻譯：任務資料不該帶介面文字，新增語言要改資料。
- 由前端先把關鍵字翻成內部值再送：比對規則分散在兩端，S48、S72 的「逐欄」與「只比目前語言」要兩邊各守一次。

### 決策 4：輸出類型的篩選與搜尋以「`outputs` 子樹轉文字後含 `"key"`」判斷，沒有方言分支

依 sd T2。key 只含小寫字母與底線，前後加雙引號後不會誤中另一個 key（例如 `single_label` 與 `multi_label`）；SQLite 與 PostgreSQL 取出的 JSON 子樹文字格式不同，但都含 `"key"` 這段。這段只寫在 `TaskRepository` 一處，由兩種資料庫的 integration 測試守住（含 `single_label` 對 `multi_label` 的誤中反例）。

替代方案：

- 依方言分別用 `json_each` 與 `jsonb ?`：兩段 SQL 各自要測、各自會壞。
- 另建「任務 × 輸出類型」關聯表：要 migration，超出本單（D24 本單不建資料表）。

### 決策 5：輸出類型名單是 `task` 模組的資料檔，啟動時載入，讀不到就不啟動

依 D2 與 sd §元件清單 `OutputTypeCatalog`、§新增共用元件搜過什麼；api-contract 定案說明「輸出類型名單讀不到」。`backend/app/modules/task/output_types.json` 依序列出每一種的 `key`、`group`、`name.zh-TW`、`name.en`；`output_types.py` 在模組載入時讀入並驗證（key 格式、唯一、兩種語言都有名稱），任何一項不合就丟例外，服務起不來。Router 驗 `outputType`、service 組名單與比對關鍵字都只讀它。測試可以用替身名單建構 service，驗證「名單隨設定改變而不改程式」。

替代方案：

- 放進 `app/core/i18n.py` 的 `MessageCatalog`：那是錯誤訊息的目錄，鍵有同步檢查；加一種輸出類型要改兩份語言檔與程式（sd §新增共用元件搜過什麼）。
- 放進資料庫：要 migration 與管理畫面，超出本單。
- 前端寫死八種：違反 Hard Rule 5 與規格 03-01 SC-013。

### 決策 6：狀態與標記階段的文字有前後端兩份，由一支 unit 測試對照規格 03-01 Q31

依 P4 與 api-contract §介面文字的來源。前端語言檔 `taskList` 供畫面顯示，後端 `statuses.py` 只供關鍵字比對、不回給前端。`backend/tests/unit/task/test_status_labels.py` 讀兩份語言檔與 `statuses.py`，逐字比對 Q31 對照表「標記階段」「狀態」兩列（測試內寫死的期望值即 Q31 的字）。

替代方案「狀態名稱也由後端名單提供」：狀態與階段是 PRD §共用狀態機定的五個值，不隨任務設定改變，沒有 Hard Rule 5 的理由；改由 API 提供會讓 `frontend-i18n` 多一個例外，也讓語言切換多一次請求。

### 決策 7：授權依賴先於所有參數驗證，`outputType` 的名單驗證寫在依賴之後

依 P6、sd §元件清單 `TaskRouter`、api-contract §共用契約「錯誤的判定順序」。四個端點都以 `Depends(require_permission("task.list.view"))` 取得 `AccessGrant`；`keyword` 長度、`limit`、`offset`、`annotationStage`、`status` 用宣告式驗證，FastAPI 在依賴之後才驗；`outputType` 要查名單，寫成宣告在 `grant` 之後的依賴（或在端點本體內驗，丟 `ValidationError` 轉 `422`），確保那一格關掉時一律先回 `403`。查詢參數逐一宣告，沒宣告的被忽略（S07）。

替代方案「`outputType` 用 `Literal` 列舉」：名單來自資料檔，寫成列舉就變成程式裡的第二份名單，違反決策 5。

### 決策 8：網址條件由一個 hook 持有，送出前整理並換算成 API 參數

依 ui-design §網址上的查詢條件、§網址與 API 參數的換算、§元件樹 hooks 表；D8、D14、P1。`use-task-list-params.ts` 是網址狀態唯一的讀寫處：解析六個參數、丟掉無效值並以取代方式整理網址、換算成 API 參數（`page` → `offset`）、改條件時歸 1 頁、搜尋停頓 300 毫秒才寫網址（D5）。頁次超出分兩種：持有一個「剛切換語言」的一次性標記，只有它在時停在最後一頁，其餘回第一頁。`use-task-list.ts` 等名單回來、網址整理完才送第一個 `listTasks`，因為後端對無效值一律 `422`。

替代方案：

- 把無效值直接送後端、遇 `422` 再整理：多一次失敗請求，而且 `422` 與「載入失敗」要另外區分。
- 照使用者管理一律停在最後一頁：違反 03-01-S20（P1）。

### 決策 9：失權處理沿用 `useAccessLoss` 與個人設定頁的頁籤標記，重新檢查照個人設定頁

依 ui-design §工作頁籤的行為、§讀取設定與快取；規格 03-01 Q27、Q33、Q35；P9。四個端點任一個回 `403 PERMISSION_DENIED` 都交給 `frontend/src/lib/use-access-loss.ts`：`clears` 只挑發現失權那一頁、目前條件的那一筆 `listTasks` 快取（P9），`recheck` 照 `features/account-profile/use-profile-data.ts`：先使登入狀態的查詢失效並重查，再以 `staleTime: 0` 重讀目前條件的那一筆 `listTasks`，回 `403 PERMISSION_DENIED` 即拒絕（與 `frontend-routes.mdx` §頁面與功能元件 `TaskListPage` 列寫的「重查登入狀態再重讀同一份條件」一致）。`use-task-list-tab-marks.ts` 照 `use-profile-tab-marks.ts`：這次到達才新開的頁籤被拒就 `removeTab` 並以取代方式導向儀表板、router state 帶 `taskListView`；已開著的頁籤標成 blocked、內容區畫 `BlockedScreen`（`headingLevel` 1）。三個讀取的快取活到頁籤關閉（ui-design §讀取設定與快取），切回時先畫快取再重查。

替代方案：

- 重新檢查改讀 `getTaskListAccess`：回應較小，但它不重查登入狀態，帳號停用或登出時要多一條路徑；與個人設定頁的做法也不一致。
- 失權時清掉整組 `listTasks` 快取：帶條件的頁籤切回時只剩骨架，違反 07-02-S28（P9）。

### 決策 10：共用層只增加，不改既有元件的行為

依 ui-design §共用層異動；D18、D25。

| 檔案                                                          | 異動                                                                                     | 為什麼不在 feature 內做                                                                                                                                                               |
| :------------------------------------------------------------ | :--------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `features/app-shell/blocked-notice-state.ts`、`appShell.json` | 第四種擋下說明 `taskListView`                                                            | 說明由儀表板既有的 `BlockedNotice` 讀，不改儀表板頁                                                                                                                                   |
| `lib/route-paths.ts`                                          | `TASK_NEW_HREF` 與 `taskDetailHref(taskId)`                                              | 位址只有一份；#759、#763 建頁時沿用                                                                                                                                                   |
| `lib/use-locked-submit.ts`                                    | 從 `features/admin/user-management/dialog-lock.ts` 搬出 `useLockedSubmit`、`closeEvents` | 第二個 feature 要用，依 F5 往下搬；搬移時把鎖從 state 改成同步旗標，修正原本同一輪渲染前的第二次點擊會重複送出的缺陷（`AGENTS.md` §Required Behaviors，PR 寫明）；使用者管理改 import |
| `components/ui/empty.tsx`                                     | 加表格儲存格尺寸                                                                         | 設計系統 `.empty-state-cell`，三種空與錯誤列共用                                                                                                                                      |
| `styles/theme.css`、`components/ui/badge.tsx`                 | `--official-run*` 三個語意名稱與 `official` 變體                                         | feature 不得直接讀 `tokens.css`（D18）                                                                                                                                                |
| `app/router.tsx`                                              | 註冊路由與 `handle.workspaceTab`                                                         | 頁籤層只靠路由宣告                                                                                                                                                                    |

中性徽章沿用 `neutral`，淺色底色與原型不同，是已核可例外（D25），不加變體。元件展示頁的 Token 對照區塊仍只顯示已核可 artifact 的四組（`theme-mapping.ts` 的 `approvedVariables`），不加 `--official-run*`；新的三組由 `design-token-mapping` 的對照層 Scenario 守。

替代方案「`official` 徽章在 feature 內寫 class 直接用 `--color-accent*`」：違反 `design-token-mapping`「元件只用語意變數」與 F6。

### 決策 11：任務列表的語言檔 `taskList` 啟動時載入

`frontend/src/lib/i18n/index.ts` 的 `ns` 加 `taskList`，比照 `profile`、`admin`：頁面不是延遲載入的，語言切換後所有文字立刻可用，也不必為一組語言檔另寫載入時機。頁籤標題仍用 `appShell` 的 `workspaceTabs.pageName.taskList`（頁籤列要畫沒有掛載的頁面的名稱）。

替代方案「像開發頁一樣延遲載入」：那是為了讓開發頁的文字不進正式建置；任務列表是正式頁面，沒有這個理由。

### 決策 12：新增任務與任務詳情的位址取自原型導覽文件

ui-design §共用層異動 只寫了「加新增任務位址與前往任務詳情的連結產生函式」，沒寫值。`docs/prototype/navigation.mdx` 的 Outgoing 已定下 `/task-management/task-new` 與 `/task-management/task-detail?task_id=<id>`，本單照它寫進 `route-paths.ts`，spec 的 Scenario 也照它驗。#759、#763 建頁時沿用同一組常數；要換位址只改這一處。

替代方案「本單自己另訂路徑（例如 `/task-management/tasks/:id`）」：與原型導覽與 07-02 頁籤同一性（以 `task_id` 為鍵）不一致，留給 #763 時再改會讓兩張單各有一份。

### 決策 13：測試資料靠擴充既有工廠與一支 e2e 種子

依 sd §資料模型異動「種子的分工」；D1。

- `backend/tests/factories/tasks.py`：`add_task` 加 `outputs`（預設改成名單裡的 key，例如 `["single_label"]`，不再用不存在的 `sentiment`）與 `updated_at` 參數；既有的 #1019 測試照常通過。
- `e2e/shared/task_db.py`：比照 `e2e/shared/account_db.py`，在 `backend/` 以 `uv run python` 執行，透過 ORM 寫任務、設定版本與成員資格，輸出 JSON；`e2e/shared/tasks.ts` 是 Playwright 端的呼叫包裝，比照 `accounts.ts`。種子不放進 `app/`，不隨 migration 寫入。
- 「關掉矩陣某一格」在 e2e 走真實的角色設定 API（`e2e/admin/role-settings.spec.ts` 的做法），不直接改資料庫。

替代方案「先做一個建立任務的端點給測試用」：那是 03-02 的範圍，且會讓測試走一條產品沒有的路。

### 決策 14：測試分層與 Scenario 標籤

依 testing-agent-rules T1、T3 與 `scenario-coverage`「測試以 Scenario ID 前綴標出涵蓋的驗收標準」。

| 層                       | 主責                                                                                                   | 位置                                                                                                         |
| :----------------------- | :----------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------- |
| 後端 unit                | `build_keyword_match`、`OutputTypeCatalog`、`statuses.py`、兩份文字對照、`limit` 與 `MAX_TASK_IDS`     | `backend/tests/unit/task/`                                                                                   |
| 後端 integration         | 四個端點：範圍、授權順序、allowlist 與答案隔離、搜尋與篩選、分頁、刪除的錯誤順序、兩個布林；兩種資料庫 | `backend/tests/integration/task/`                                                                            |
| 前端（Vitest＋RTL＋MSW） | 網址條件、畫面狀態、刪除視窗、通知、失權三種時機、語言切換                                             | `frontend/src/features/task-management/task-list/*.test.ts(x)`、`frontend/src/app/task-list-page.*.test.tsx` |
| e2e                      | 跨頁與真實矩陣：側欄進入、儀表板卡 A、資料集分析擋下、失權帶回與切回、頁籤、移交的 07-01、07-02 列表端 | `e2e/task-management/task-list.spec.ts`                                                                      |

完整驗證某條 03-01 驗收標準的測試在標題或 docstring 開頭帶 `[03-01-S<n>]`；D15 的三個內部值正向 Scenario 與 spec 裡沒有規格 ID 的 Scenario 不帶 ID，在 docstring 寫出 spec 的 Scenario 名稱。e2e 的檔名照 T1 的 `e2e/<module>/<page>.spec.ts`，模組名取原型的 `task-management`。

## Risks / Trade-offs

- [JSON 取值在兩種資料庫產生的子樹文字不同，比對失準] → 決策 4 只比 `"key"` 這段；integration 測試在兩種資料庫各跑，含 `single_label` 對 `multi_label` 的反例（sd T2）。
- [SQLite 的 `lower()` 只轉 ASCII，非 ASCII 的大小寫在 Lite 版不忽略] → 接受；規格的例子是中文與英文字母，測試只用這兩種，並在測試 docstring 寫明這個已知差異（sd T4）。
- [`LIKE '%x%'`、`count` 與大 `OFFSET` 在任務很多時變慢] → 目前規模可接受，出現實際瓶頸再另開 issue（sd T3）。
- [一頁的列與生效角色是兩次讀取，中間有人被移除時布林短暫不一致] → 不放寬任何操作，刪除仍由條件式 `UPDATE` 判定；下一次讀取就一致（sd T10）。
- [`limit` 上限與 `MAX_TASK_IDS` 日後各改各的] → unit 測試綁住兩者，`active_roles_by_task` 超過時丟 `ValueError`，不會靜默截斷（sd T9）。
- [前後端兩份狀態文字漂移] → 決策 6 的對照測試。
- [任務詳情與新增任務的位址在 #763、#759 改掉] → 位址只在 `route-paths.ts`（決策 12）；改了要同步本單 spec 的三個 Scenario，由改的那張單處理。
- [共用層與同時進行的單撞車] → 本單執行期間不和其他產品單並行（`AGENTS.md` Dispatch）；`useLockedSubmit` 搬移時改成同步旗標，新測試先在舊實作上紅燈證明重複送出、改後轉綠，使用者管理既有測試守住其餘行為。
- [測試工廠預設的輸出類型改掉，影響 #1019 的測試] → 只改 `add_task` 的預設，`test_task_constraints.py` 直接寫 `config_payload` 的那一支不受影響；兩種資料庫重跑 `backend/tests/integration/task/` 確認。
- [中性徽章的淺色底色與原型不同] → D25 已核可為例外，ui-design 已同步（d79c93af）；實作照 D25 沿用 `neutral`。

## Migration Plan

- **資料庫**：沒有 migration，不建也不改資料表（D24）；三張表由 #1019 的 revision `c5917723a094` 建立。正式環境目前沒有任何任務列（建立任務的入口在 03-02），所以本單上線不讀到也不寫到既有任務資料。
- **部署**：一般的程式部署；新端點與新路由同一次上線。前端呼叫的四個端點都是新增，舊版前端不會呼叫它們，前後端不需要分開上線的順序。
- **回滾**：revert 這張 PR 即可：端點、路由、語言檔與共用層的增加一起移除；`useLockedSubmit` 回到原位置；沒有資料要還原。若回滾前已有任務被封存，`archived_at` 與 `archived_by_user_id` 留在 `task` 上，舊版本不讀這兩欄，不影響行為。
- **常駐文件**：`backend-modules.mdx`、`error-codes.mdx`、`endpoint-authorization.mdx`、`frontend-routes.mdx` 已在規劃階段寫進規劃中的部分；實作後由寫那段程式的角色依程式校正並改成現況（見 tasks）。字典與 ER 只有 §`task` 的推導值說明（sd §資料模型異動），由 `[@dba]` 依實作確認。

## Open Questions

無。會改變 spec、做法或 task 切分的問題都已在 clarification（Q1～Q3、D1～D29）定案；決策 12 的位址有文件可依，不是待決。
