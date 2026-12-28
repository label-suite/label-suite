# Tasks

依據：行為看 `specs/user-management/spec.md`，理由看 [design.md](./design.md)（D1～D8），後端看 [system-design.md](./system-design.md)（sd），畫面看 [ui-design.md](./ui-design.md)（ui），參數看 [api-contract.md](./api-contract.md)，裁定看 [clarification.md](./clarification.md)（T1～T7）。

路徑縮寫：`ACC/` 是 `backend/app/modules/account/`，`BT/` 是 `backend/tests/`，`UM/` 是 `frontend/src/features/admin/user-management/`。

## 怎麼做

後端、前端各一人，同一個分支與 worktree。第 1 組照順序做完，之後第 2 組和第 3、4 組平行，第 5 組等兩邊都完成。

- **TDD**：先寫測試，看過它因為行為還沒做而失敗，再實作。期望的順序逐列寫定，不用被測的程式算。
- **提交**：每個 task 一個 commit，只加自己的檔案。`scenario-ledger.json` 只由 5.4 改，避免兩人同時改。
- **驗收編號**：標題開頭寫 `[06-01-S<n>]`，後面接 Scenario 名稱；每個編號由哪個 task 驗，寫在該 task 裡。
- **後端兩輪**：`cd backend && uv run pytest <檔案>`，再加 `TEST_DATABASE_URL=postgresql+asyncpg://…`（本機 `docker run postgres:16`）跑一次，PostgreSQL 那一輪 0 skipped。
- **後端檢查**：`cd backend && uv run ruff check . && uv run ruff format --check . && uv run mypy --strict app tests/support && uv run lint-imports && uv run pytest -m lint -p no:xdist tests/lint && uv run pytest tests/unit/test_size_limits.py`
- **前端檢查**：`pnpm --filter frontend lint && pnpm --filter frontend typecheck && pnpm --filter frontend test && pnpm --filter frontend build`
- **不碰**：`backend/app/core/`、`frontend/src/components/`、`frontend/src/lib/`（語言檔 `admin.json` 除外）、`design/`、`docs/specs/`。需要改到時停下來回報。
- **測試檔的長度**：`BT/integration/account/test_user_list.py` 已接近 400 行，排序的測試放新檔。

## 1. 契約（照順序）

- [x] 1.1 `listUsers` 收 `sort`：`ACC/schemas/users.py` 加 `UserListSort` 與預設值，由 `ACC/schemas/__init__.py` 匯出；`ACC/router/users.py` 宣告參數；`ACC/service/user_directory.py` 的 `list_users` 收下它，這時還不影響順序（D4）。先寫 `BT/integration/account/test_user_list_sorting.py`：「名單以外的排序被拒絕」四種，`errors` 的 `code` 是 `literal_error`；六個值各回 `200`；沒帶時和 `created_at.desc` 相同；「沒有權限時先回 403」含未登入的 `401`，回應沒有帳號資料。`BT/integration/account/test_user_list.py` 的 `test_an_unknown_query_parameter_is_ignored` 改用真的不認得的名字（T3）。重新產生 `backend/openapi.json` 與 `docs/diagrams/architecture/api.openapi.json`（`cd backend && uv run python -m app.scripts.export_openapi`），確認和 api-contract 一致；不改 `frontend/`。驗證：兩個測試檔兩輪、`BT/unit/test_openapi.py`、「後端檢查」 [@backend-developer]
- [x] 1.2 重新產生前端用戶端：`pnpm --filter frontend api:generate`，只提交 `frontend/src/api/generated/`；確認 `ListUsersParams` 有可省略的 `sort`，六個值和 api-contract 相同。驗證：「前端檢查」（等 1.1） [@frontend-developer]

## 2. 後端：真的排序（可和第 3、4 組平行）

- [x] 2.1 新增 `ACC/service/user_list_order.py` 的 `USER_LIST_ORDER`，只收 `ManagedUserData`：三個可選的欄位與同分九項，照 sd §順序（D1、D3）。先寫 `BT/unit/account/test_user_list_order.py`：「排序值相同時依看得到的內容」整張表，每一列把識別碼對調再比一次、兩個方向各一次；「重發設定密碼信」那一項只看啟用中的帳號；沒有姓名與 Email 的列兩個方向都在最後；任意打亂輸入結果相同。驗證：該檔；「後端檢查」（等 1.1） [@backend-developer]
- [x] 2.2 讀取改成一句：`ACC/repository/managed_users.py` 以 `matching(filters)` 取代 `search` 與 `count`；`ACC/service/user_directory.py` 先全部換成 `ManagedUserData` 再排，算總數、切頁（D1、D2）。先改 `BT/integration/account/test_user_list.py`：`test_the_newest_account_comes_first_and_equal_times_break_on_the_id` 改成新的同分規則並改名，保留 `[06-01-S16]`。再於 `BT/integration/account/test_user_list_sorting.py` 加：三欄兩個方向；`[06-01-S105]`，兩種 `Accept-Language`；`[06-01-S106]`，帳號經建立帳號的端點輸入大小寫混合的 Email；排序和關鍵字、兩個篩選一起用；`offset` 超過總數是空頁、`total` 不變；讀列表是一句，第 1 頁、第 3 頁與 100 筆都相同；讀完沒有多出異動紀錄。驗證：`BT/integration/account/test_user_list*.py` 全部兩輪；「後端檢查」（等 2.1） [@backend-developer]
- [x] 2.3 已刪除的帳號：新增 `BT/integration/account/test_user_list_deleted_sorting.py`：`[06-01-S107]` 25 個，兩頁合起來剛好 25 個，四種 `sort` 順序相同；「已刪除的帳號順序不透露原本是誰」，短碼在同一個資料庫不能重複，所以兩組放在兩個分開、全新的資料庫狀態，帳號以真的刪除端點刪除，再把建立時間與短碼設成逐一相同，兩組之間只有刪除前的姓名與 Email 對調；比完之後，在其中一組把改寫的姓名與 Email 改成相反的先後再讀一次；「以已刪除帳號的舊資料搜尋時換排序也找不到」，四種關鍵字、六種 `sort`、有沒有 `status=deleted` 的每一種組合都是 0 列、`total` 是 0，回應本文沒有任何舊的值或改寫值；沒有選狀態時六種 `sort` 都沒有已刪除的帳號，`total` 不計。驗證：該檔兩輪；**暫時改成用資料庫的姓名或 Email 排時，「不透露原本是誰」那一則要轉紅**（兩欄各試一次、不提交，結果寫進回報）；`BT/integration/account/test_user_list_deleted.py` 不改也通過；「後端檢查」（D1；等 2.2） [@backend-developer]
- [x] 2.4 重量 5,000 個帳號：用正式的程式，兩種資料庫、三種欄位各 5 次，記下讀取加排序的時間、事件迴圈最長停頓、當時的 1 分鐘平均負載，寫進 issue #1372。在負載低的 GitHub 主機上量，不用本機；量測的程式與跑它的設定都不進這個 PR。**讀取加排序超過 0.5 秒就停下來回報**；停頓超過 100 毫秒只回報、照樣往下做，不自己改 `backend/app/core/`。驗證：數字與負載在 issue 上（T1；等 2.2） [@backend-developer]
- [x] 2.5 文件：依實作校正 `docs/diagrams/architecture/backend-modules.mdx` 的 §account（service 表、使用者管理的 Class Diagram）與 §決策紀錄（sd §常駐文件異動），寫法照 `openspec/config.yaml` 的四條；一併改掉 `ACC/` 裡還寫著舊順序的說明文字。驗證：`pnpm check:specs`（等 2.3） [@backend-developer]
- [x] 2.6 重新產生 openapi.json 與前端型別並確認與 api-contract 一致：跑 `pnpm api:sync`，`backend/openapi.json`、`docs/diagrams/architecture/api.openapi.json`、`frontend/src/api/generated/` 都沒有差異；有差異時只提交前兩個，用戶端交給前端開發者。驗證：這三處沒有差異；「後端檢查」（等 2.5） [@backend-developer]

## 3. 前端：篩選（可和第 2 組平行）

- [x] 3.1 `UM/use-user-list-params.ts` 加 `sort` 與 `setSort`，`UM/use-user-list.ts` 只在不是預設時送出（sd §前端）。先改 `UM/use-user-list-params.test.tsx`：`[06-01-S109]` 兩種無效的值，整理完才讀列表；`[06-01-S108]` 從網址還原；換排序回到第 1 頁、帶上搜尋框還沒套用的字、其他條件與每頁筆數不變、取代歷史紀錄；`clearFilters` 不碰 `sort`；有沒有條件不看 `sort`，但看還沒套用的字；選回預設時網址沒有 `sort`；`offset` 照舊拿掉、不認得的參數保留。驗證：該檔；「前端檢查」（等 1.2） [@frontend-developer]
- [x] 3.2 工具列：`UM/user-list-toolbar.tsx` 改用 `layout="filters"`、兩個 `SingleFilter` 與 `ListToolbarClear`，照 ui §元件樹 的順序；刪掉兩種語言 `admin.json` 的「角色篩選」「全部角色」「狀態篩選」「全部狀態」四個字。先改 `UM/user-list.test.tsx`：`[06-01-S100]` 中英文；`[06-01-S101]` 含焦點；`[06-01-S102]` 第 (2) 種；`[06-01-S73]` 改成沒有選狀態；兩個篩選的選項與順序；打了字還沒套用時「清除篩選」就出現。用到舊下拉的 `UM/user-list-conditions.test.tsx` 一起改操作方式；找「清除篩選」的測試指明是工具列還是表格位置那一顆，要驗的事不變。驗證：`UM/` 全部測試；`git grep -nE "角色篩選|全部角色" -- frontend/src/features frontend/src/lib` 沒有輸出；「前端檢查」（等 3.1） [@frontend-developer]
- [x] 3.3 清除後焦點到搜尋框：`UM/user-management-view.tsx` 兩顆走同一個處理，刪掉 `UM/use-clear-focus.ts`（D6、T4）。先改 `UM/user-list-conditions.test.tsx`：「清除篩選後的焦點」工具列與表格位置各一次；等待期間移到別處時不拉回來。驗證：該檔與 `UM/user-delete.test.tsx`，後者的焦點斷言不改；「前端檢查」（等 3.2） [@frontend-developer]

## 4. 前端：排序（可和第 2 組平行）

- [x] 4.1 骨架與列用同一張表格：`UM/user-table.tsx` 自己畫表頭，內容是列或骨架列；`UM/user-table-skeleton.tsx` 只留骨架列與下方的灰條，五列、「載入中」與寬度不變（D5）。先在 `UM/user-list.test.tsx` 加：列回來之後表頭是同一個 DOM 節點；骨架時的 `aria-busy` 與「載入中」和現在相同。驗證：`UM/` 全部測試；「前端檢查」（等 3.3） [@frontend-developer]
- [x] 4.2 表頭排序：`UM/user-management-view.tsx` 以 `ListSorting` 包住工具列與列表；`UM/user-table.tsx` 用 `DataTable` 的 `sortable` 與 `[&_th]:bg-transparent`（D7、T6），三欄換成 `SortableHead`；欄的鍵、種類與名稱照 ui §元件樹。先寫 `UM/user-list-sorting.test.tsx`：`[06-01-S104]` 三種一則參數化測試，斷言網址與送出的參數，回來之前舊的列留著；另三欄沒有箭頭、不能點；`[06-01-S102]` 第 (1) 種；`[06-01-S103]` 含網址與焦點；「骨架換成列時表頭的焦點還在」。驗證：該檔；「前端檢查」（等 4.1） [@frontend-developer]
- [x] 4.3 換排序時讀取失敗：新增 `UM/use-sort-focus.ts`，找「重試」與判斷焦點落空的方法和 `UM/use-delete-focus.ts` 共用一份（D6、T5）。先在 `UM/user-list-sorting.test.tsx` 加：「換排序時讀取失敗」兩種；換篩選、重新整理失敗時不移動焦點；從手機的排序按鈕換時焦點留在按鈕。驗證：該檔與 `UM/user-delete.test.tsx`；「前端檢查」（等 4.2） [@frontend-developer]
- [x] 4.4 手機的排序按鈕與播報：`UM/user-list-toolbar.tsx` 放 `SortMenu`，位置照 ui §元件樹。先在 `UM/user-list-sorting.test.tsx` 加：`[06-01-S110]` 中英文；`[06-01-S111]` 六種乘兩種語言一則參數化測試，含表頭的 `aria-sort`，剛進來與切換語言時不說。驗證：該檔；「前端檢查」（等 4.3） [@frontend-developer]

## 5. 前端：真的瀏覽器、樣式與文件

- [x] 5.1 合進 #1371：它已合併就合 `origin/main`，還沒合併就合它的分支。`backend-modules.mdx`、`frontend-routes.mdx`、`scenario-ledger.json` 兩邊的內容都留，決策紀錄兩列都在；產生的檔案以 `pnpm api:sync` 重做、不手改。驗證：「前端檢查」、`cd backend && uv run pytest tests/unit/test_openapi.py`、`pnpm check:specs`（等 2.6、4.4） [@frontend-developer]
- [x] 5.2 E2E 既有的測試：`e2e/admin/` 的 `user-management.spec.ts`、`account-deletion.spec.ts`、`account-deletion-acceptance.spec.ts`、`admin-refetch-acceptance.spec.ts` 改用篩選按鈕，選一個篩選的動作沿用 #1371 放在 `e2e/shared/task-list-page.ts` 的那一個；「清除篩選」指明是哪一顆。要驗的事不變；`[06-01-S08]` 手機那一趟加上用排序按鈕換一次排序。驗證：`cd e2e && pnpm exec playwright test` 上述四檔與 `task-management/list-pagination-acceptance.spec.ts`、`pnpm --filter e2e test:static`（等 5.1） [@frontend-developer]
- [x] 5.3 E2E 版面與新的行為：新增 `e2e/admin/user-list-sorting.spec.ts`：ui §版面與控制項對照 的工具列、選單、表頭與沒有符合的各列，1470 與 390，中文與英文都沒有橫向捲動；`[06-01-S105]` 點表頭後真的換了順序；`[06-01-S108]` 重新整理；「換排序不留瀏覽紀錄」從側欄進入，換一次排序再按上一頁；「排序按鈕只在手機出現」767 與 768。不用固定的等待。其他測試也會建立帳號，順序的斷言用關鍵字只留自己建立的。驗證：該檔、`pnpm --filter e2e test:static`（等 5.2） [@frontend-developer]
- [x] 5.4 驗收紀錄：`scenario-ledger.json` 拿掉 06-01-S100～S111 共 12 筆；兩層都帶同一個編號的（S105、S108），照 S73 那一筆的寫法登記由哪一層負責，S73 的說明改成沒有選狀態。驗證：`pnpm check:scenarios --page 06-01` 對 S73、S100～S111 沒有任何一行；`node scripts/check-scenario-coverage.mjs --check-input` 通過（等 5.3） [@frontend-developer]
- [x] 5.5 樣式比對：啟動自己的前端，以系統管理員登入，跑 `node scripts/compare-prototype-impl.mjs openspec/changes/user-list-controls/style-map.json --frontend <網址>`，需要時校正前端的 selector。量不到的照 ui §版面與控制項對照 逐條看，淺色與深色、中文與英文各一次。驗證：結束碼 0，回報輸出與看過的項目（等 5.3） [@frontend-developer]
- [x] 5.6 文件：依實作校正 `docs/diagrams/architecture/frontend-routes.mdx`（ui §常駐文件異動），寫法照 `openspec/config.yaml` 的四條。驗證：`pnpm check:specs` 與 `node scripts/check-component-reuse.mjs`（等 5.3） [@frontend-developer]

## 6. 整合檢查

- [ ] 6.1 把 `origin/main` 合進分支，共用檔案照 5.1 處理；在對方那邊有意義上的不同時停下來回報。跑「後端檢查」、「前端檢查」、`pnpm check:specs`、`pnpm exec openspec validate user-list-controls --strict`；`git diff --name-only origin/main...HEAD` 沒有「不碰」的檔案（前置的單還沒合併時，以它們的分支比）；`uv.lock`、`pnpm-lock.yaml` 沒有因本單改變。完整的測試以 PR 的 CI 確認（等 5.4、5.5、5.6）（留著：由主 session 在合併前以 pull request 的 CI 確認） [@frontend-developer]

## Workflow follow-up

- 第 2 組完成後審查後端那一半，第 4 組完成後審查前端那一半；第 5、6 組完成後再審一次，然後驗收。
- 歸檔時由 `ops` 改 `docs/specs/06-admin/index.mdx` 的 06-01 那一列。
- `sortable` 固定替每格表頭塗底色，#1373 也會遇到；要不要改共用元件，由那一張決定。
