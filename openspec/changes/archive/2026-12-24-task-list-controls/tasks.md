# Tasks

依據：行為看 `specs/task-list/spec.md`，理由看 [design.md](./design.md)（D1～D7），後端看 [system-design.md](./system-design.md)（sd），畫面看 [ui-design.md](./ui-design.md)（ui），參數看 [api-contract.md](./api-contract.md)。

路徑縮寫：`TASK/` 是 `backend/app/modules/task/`，`BT/` 是 `backend/tests/`，`TL/` 是 `frontend/src/features/task-management/task-list/`。

## 怎麼做

後端、前端各一人，同一個分支與 worktree。第 1 組照順序做完，之後第 2 組和第 3、4 組平行，第 5 組等兩邊都完成。

- **TDD**：先寫測試，看過它因為行為還沒做而失敗，再實作。期望的順序逐列寫定，不用被測的程式算。
- **提交**：每個 task 一個 commit，只加自己的檔案。`scenario-ledger.json` 只由 5.3 改，避免兩人同時改。
- **驗收編號**：標題開頭寫 `[03-01-S<n>]`，後面接 Scenario 名稱；每個編號由哪個 task 驗，寫在該 task 裡。
- **後端兩輪**：`cd backend && uv run pytest <檔案>`，再加 `TEST_DATABASE_URL=postgresql+asyncpg://…`（本機 `docker run postgres:16`）跑一次，PostgreSQL 那一輪 0 skipped。
- **後端檢查**：`cd backend && uv run ruff check . && uv run ruff format --check . && uv run mypy --strict app tests/support && uv run lint-imports && uv run pytest -m lint -p no:xdist tests/lint && uv run pytest tests/unit/test_size_limits.py`
- **前端檢查**：`pnpm --filter frontend lint && pnpm --filter frontend typecheck && pnpm --filter frontend test && pnpm --filter frontend build`
- **不碰**：`backend/app/core/`、`frontend/src/components/`、`frontend/src/lib/`（語言檔 `taskList.json` 除外）、`design/`、`docs/specs/`。需要改到時停下來回報。

## 1. 契約（照順序）

- [x] 1.1 `listTasks` 收 `sort`：`TASK/schemas/listing.py` 加 `TaskListSort` 與預設值，`TaskListQuery` 加 `sort`；`TASK/router/listing.py` 宣告參數；`TASK/schemas/__init__.py` 匯出。這時還不影響順序（D4）。先寫 `BT/integration/task/test_task_list_query.py`：「名單以外的排序被拒絕」四種，`errors` 的 `code` 是 `literal_error`；四個值各回 `200`；沒帶時和 `updated_at.desc` 相同。`BT/integration/task/test_task_list_authz.py`：「沒有權限時先回 403」與未登入的 `401`。重新產生 `backend/openapi.json` 與 `docs/diagrams/architecture/api.openapi.json`（`cd backend && uv run python -m app.scripts.export_openapi`），確認和 api-contract 一致；不改 `frontend/`。驗證：兩個測試檔兩輪、`BT/unit/test_openapi.py`、「後端檢查」 [@backend-developer]
- [x] 1.2 重新產生前端用戶端：`pnpm --filter frontend api:generate`，只提交 `frontend/src/api/generated/`；確認 `ListTasksParams` 有可省略的 `sort`，四個值和 api-contract 相同。驗證：「前端檢查」（等 1.1） [@frontend-developer]

## 2. 後端：真的排序（可和第 3、4 組平行）

- [x] 2.1 新增 `TASK/service/listing_order.py` 的 `TASK_LIST_ORDER`，`TaskRow` 加 `leads`（預設為否，2.2 才讀）：兩個可選的欄位與同分七項，照 sd §順序（D2）。先寫 `BT/unit/task/test_listing_order.py`：「排序值相同時依看得到的內容」整張表，每一列把識別碼對調再比一次、兩個方向各一次；草稿沒有階段排最後；名單上沒有的輸出類型也分得出先後；「刪除」那一項只看草稿，不是草稿的兩列 `leads` 不同時由後面的項目決定；任意打亂輸入結果相同。驗證：該檔；「後端檢查」（等 1.1） [@backend-developer]
- [x] 2.2 讀取改成一句：`TASK/repository/listing.py` 以 `matching(scope, filters)` 取代 `page`，同一句多讀 `leads`（系統管理員都是否；`TaskRow` 的欄位在 2.1 先加），拿掉 `TaskPage`（含 `TASK/repository/__init__.py` 的匯出）；`TASK/service/listing.py` 排序、算總數、切頁，`canDelete` 改用 `leads`，只替這一頁讀角色與矩陣給 `canViewDetail`（D1；sd §順序）。先改 `BT/integration/task/test_task_list_paging.py`：`test_newest_update_comes_first_and_ties_break_by_id` 改成新的同分規則，保留 `[03-01-S16]`。再寫 `BT/integration/task/test_task_list_sorting.py`：`[03-01-S89]` 七個名稱、兩種 `Accept-Language`、兩個方向；更新時間兩個方向；`[03-01-S90]` 25 個看得到的內容全部相同的任務，兩頁合起來剛好 25 個；兩個草稿只差有沒有「刪除」（呼叫者是其中一個的專案負責人、另一個的標記員），識別碼對調後先後相同，已停用的專案負責人不算；排序和關鍵字、三個篩選一起用；`offset` 超過總數是空頁、`total` 不變；讀 `task` 列表的句數是一句，第 1 頁、第 3 頁與 100 筆都相同。驗證：`BT/integration/task/test_task_list_*.py` 全部兩輪；「後端檢查」（等 2.1） [@backend-developer]
- [x] 2.3 看不到的不影響結果：新增 `BT/integration/task/test_task_list_sorting_isolation.py`，「看不到的任務不影響排序與總數」四種 `sort` 各比前後兩次，別人的任務含沒有參與、已封存、成員資格已停用三種；「標記員換排序也拿不到答案」。驗證：該檔兩輪；把範圍從 `WHERE` 拿掉時前一則會紅（試過、不提交）；「後端檢查」（D3；等 2.2） [@backend-developer]
- [x] 2.4 重量 5,000 個任務：用正式的程式與系統管理員的範圍，兩種資料庫、兩種欄位各 5 次，記下讀取加排序的時間、事件迴圈最長停頓、當時的 1 分鐘平均負載，寫進 issue #1371。在負載低的 GitHub 主機上量，不用本機；量測的程式與跑它的設定都不進這個 PR。**讀取加排序超過 0.5 秒就停下來回報**；停頓超過 100 毫秒只回報、照樣往下做，不自己改 `backend/app/core/`。驗證：數字與負載在 issue 上（design §Risks；等 2.2） [@backend-developer]
- [x] 2.5 文件：依實作校正 `docs/diagrams/architecture/backend-modules.mdx` 的 §03-01 任務列表 與 §決策紀錄（sd §常駐文件異動），寫法照 `openspec/config.yaml` 的四條；一併改掉 `TASK/` 裡還寫著舊順序的說明文字。驗證：`pnpm check:specs`（等 2.3） [@backend-developer]
- [x] 2.6 重新產生 openapi.json 與前端型別並確認與 api-contract 一致：跑 `pnpm api:sync`，`backend/openapi.json`、`docs/diagrams/architecture/api.openapi.json`、`frontend/src/api/generated/` 都沒有差異；有差異時只提交前兩個，用戶端交給前端開發者。驗證：`git status` 乾淨；「後端檢查」（等 2.5） [@backend-developer]

## 3. 前端：篩選（可和第 2 組平行）

- [x] 3.1 `TL/use-task-list-params.ts` 加 `sort` 與 `setSort`，`toListTasksParams` 只在不是預設時送出（D5；sd §前端）。先改 `TL/use-task-list-params.test.tsx`：`[03-01-S94]` 三種無效的值，整理完才讀列表；`[03-01-S93]` 從網址還原；`[03-01-S73]` 加上換一次排序；`[03-01-S66]` 切換語言留著 `sort`；換排序回到第 1 頁、帶上搜尋框還沒套用的字、其他條件與每頁筆數不變；`clearFilters` 不碰 `sort`；`showClear` 不看 `sort`；選回預設時網址沒有 `sort`。驗證：該檔；「前端檢查」（等 1.2） [@frontend-developer]
- [x] 3.2 三顆篩選按鈕：`TL/task-list-filters.tsx` 換成三個 `SingleFilter`；`TL/task-list-toolbar.tsx` 改用 `layout="filters"` 與 `ListToolbarClear`，照 ui §元件樹 的順序與「要一起改掉的舊寫法」；刪掉兩種語言 `taskList.json` 的六個字。先改 `TL/task-list-toolbar.test.tsx`：`[03-01-S46]`；`[03-01-S82]` 中英文；`[03-01-S83]`；`[03-01-S84]`；`[03-01-S85]` 四種按鍵一則參數化測試；`[03-01-S86]` 中英文；「狀態篩選列出五個狀態」與輸出類型依名單順序；「輸出類型的名單還沒回來」。用到舊下拉的 `TL/task-list-conditions.test.tsx`、`frontend/src/app/task-list-page.test.tsx`、`frontend/src/app/task-list-page.blocked.test.tsx`、`frontend/src/app/app-shell-layout.history-owner.test.tsx` 一起改操作方式，要驗的事不變。驗證：上述檔案；`git grep -nE "依(輸出類型|標記階段|狀態)篩選" -- frontend/src` 沒有輸出；「前端檢查」（等 3.1） [@frontend-developer]
- [x] 3.3 清除後焦點到搜尋框：`TL/task-list-view.tsx`（D6）。先改 `TL/task-list-conditions.test.tsx`：「清除篩選後的焦點」工具列與空狀態兩顆各一次，框是空的；刪除任務之後的焦點那幾則不改也通過。驗證：該檔與 `TL/task-delete.test.tsx`；「前端檢查」（等 3.2） [@frontend-developer]

## 4. 前端：排序（可和第 2 組平行）

- [x] 4.1 表頭：`TL/task-list-view.tsx` 以 `ListSorting` 包住工具列與表格卡片；`TL/task-table.tsx` 用 `DataTable` 的 `sortable`，兩欄換成 `SortableHead`；欄的鍵、種類與名稱照 ui §元件樹。先寫 `TL/task-list-sorting.test.tsx`：`[03-01-S87]` 四種一則參數化測試，斷言網址與送出的參數，回來之前舊的列留著；`[03-01-S88]`；`[03-01-S91]` 含焦點；`[03-01-S92]` 兩種；「用鍵盤換排序後的焦點」；骨架、空的、載入失敗時表頭都在而且能按。驗證：該檔、`TL/task-list-states.test.tsx`；「前端檢查」（等 3.3） [@frontend-developer]
- [x] 4.2 手機的排序按鈕與播報：`TL/task-list-toolbar.tsx` 放 `SortMenu`，位置照 ui §元件樹。先在 `TL/task-list-sorting.test.tsx` 加：`[03-01-S95]` 中英文；`[03-01-S96]`；`[03-01-S97]` 四種乘兩種語言一則參數化測試，含表頭的 `aria-sort`，剛進來與切換語言時不說。改 `TL/task-list-toolbar.test.tsx`：`[03-01-S65]` 的按鈕、表頭與排序的英文；`[03-01-S66]` 加上依任務名稱排序。驗證：兩個檔；「前端檢查」（等 4.1） [@frontend-developer]

## 5. 前端：真的瀏覽器、樣式與文件

- [x] 5.1 E2E 既有的測試：`e2e/shared/task-list-page.ts` 加共用的「選一個篩選」，`e2e/task-management/` 的 `task-list.spec.ts`、`task-list-tabs.spec.ts`、`task-detail-tabs.spec.ts`、`list-pagination-acceptance.spec.ts` 改用它，要驗的事不變；手機那兩趟（`task-list.spec.ts` 與 `task-detail-tabs.spec.ts` 的 `[03-01-S67]`）加上用排序按鈕換一次排序；`task-list-tabs.spec.ts` 的「上一頁只在同一個頁籤內移動（列表端）」在按上一頁之前換一次排序，按了之後仍在任務列表頁籤，網址保留最後的篩選、排序與頁次。驗證：`cd e2e && pnpm exec playwright test` 上述四檔、`pnpm --filter e2e test:static`（等 2.6、4.2） [@frontend-developer]
- [x] 5.2 E2E 版面與新的行為：`e2e/task-management/task-list-layout.spec.ts` 的四則工具列改成 ui §版面與控制項對照 的 1470 與 390，中文與英文都沒有橫向捲動；新增 `e2e/task-management/task-list-sorting.spec.ts`：`[03-01-S89]` 點表頭後真的換了順序，`[03-01-S93]` 重新整理，`[03-01-S96]` 390 寬，「排序按鈕只在手機出現」767 與 768。不用固定的等待。驗證：兩檔、`pnpm --filter e2e test:static`（等 5.1） [@frontend-developer]
- [x] 5.3 驗收紀錄：`scenario-ledger.json` 拿掉 03-01-S82～S97 與 S46、S65、S66、S73 共 20 筆；S89、S93、S96 兩層都有測試，各留一筆寫明由哪一層負責（`owner`）與理由：S89 是 `integration`，S93、S96 是 `e2e`。驗證：`pnpm check:scenarios --page 03-01` 對這 20 條沒有任何一行；`node scripts/check-scenario-coverage.mjs --check-input` 通過（等 5.2） [@frontend-developer]
- [x] 5.4 樣式比對：啟動自己的前端，跑 `node scripts/compare-prototype-impl.mjs openspec/changes/task-list-controls/style-map.json --frontend <網址>`，需要時校正前端的 selector。量不到的照 ui §版面與控制項對照 逐條看，淺色與深色、中文與英文各一次。驗證：結束碼 0，回報輸出與看過的項目（等 5.2） [@frontend-developer]
- [x] 5.5 文件：依實作校正 `docs/diagrams/architecture/frontend-routes.mdx`（ui §常駐文件異動），寫法照 `openspec/config.yaml` 的四條。驗證：`pnpm check:specs` 與 `node scripts/check-component-reuse.mjs`（等 5.2） [@frontend-developer]

## 6. 整合檢查

- [ ] 6.1 把 `origin/main` 合進分支，衝突時兩邊的內容都留：#1338 可能改 `TL/`、`frontend-routes.mdx`、`backend-modules.mdx` 與產生的檔案，產生的檔案以 `pnpm api:sync` 重做、不手改；共用檔案在對方那邊有意義上的不同時停下來回報。跑「後端檢查」、「前端檢查」、`pnpm check:specs`、`pnpm exec openspec validate task-list-controls --strict`；`git diff --name-only origin/main...HEAD` 沒有「不碰」的檔案（前置的單還沒合併時，以它們的分支比）；`uv.lock`、`pnpm-lock.yaml` 沒有因本單改變。完整的測試以 PR 的 CI 確認（等 2.6、5.3、5.4、5.5）（留著：由主 session 在合併前以 pull request 的 CI 確認） [@frontend-developer]

## Workflow follow-up

- 第 2 組完成後審查後端那一半，第 4 組完成後審查前端那一半；第 5、6 組完成後再審一次，然後驗收。
- 歸檔時由 `ops` 改 `docs/specs/03-task-management/index.mdx` 的 03-01 那一列。
- 歸檔時核對主規格 `task-list` 的七條，和 #1338 等前置的單改過的條文沒有互相蓋掉。
- M-1、M-2 由 #1369 的待確認單處理，本單不另開。
