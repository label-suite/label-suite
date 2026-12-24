# Tasks

依據：行為看 `specs/`，理由看 [design.md](./design.md)（D1～D7），後端看 [system-design.md](./system-design.md)（sd），畫面看 [ui-design.md](./ui-design.md)（ui），參數看 [api-contract.md](./api-contract.md)，裁定看 [clarification.md](./clarification.md)（T1～T7）。

路徑縮寫：`TK/` 是 `backend/app/modules/task/`，`BT/` 是 `backend/tests/`，`TD/` 是 `frontend/src/features/task-management/task-detail/`，`MB/` 是 `TD/members/`。

## 怎麼做

後端、前端各一人，同一個分支與 worktree。第 1 組照順序做完，之後第 2 組和第 3 組平行，第 4 組等兩邊都完成。

- **TDD**：先寫測試，看過它因為行為還沒做而失敗，再實作。期望的順序逐列寫定，不用被測的程式算。
- **提交**：每個 task 一個 commit，只加自己的檔案。`scenario-ledger.json` 只由 4.3 改。
- **驗收編號**：標題開頭寫 `[03-03-S<n>]`，後面接 Scenario 名稱；每個編號由哪個 task 驗，寫在該 task 裡。
- **後端兩輪**：`cd backend && uv run pytest <檔案>`，再加 `TEST_DATABASE_URL=postgresql+asyncpg://…`（本機 `docker run postgres:16`）跑一次，PostgreSQL 那一輪 0 skipped。
- **後端檢查**：`cd backend && uv run ruff check . && uv run ruff format --check . && uv run mypy --strict app tests/support && uv run lint-imports && uv run pytest -m lint -p no:xdist tests/lint && uv run pytest tests/unit/test_size_limits.py`
- **前端檢查**：`pnpm --filter frontend lint && pnpm --filter frontend typecheck && pnpm --filter frontend test && pnpm --filter frontend build`
- **不碰**：`backend/app/core/`、`TK/service/workload.py`、`TK/run_selection.py`、`frontend/src/components/`、`design/`、`docs/specs/`。需要改到時停下來回報。

## 1. 合併前置與契約（照順序）

- [ ] 1.1 合進 `origin/main`，它要已經含 #1327、#1371 與 #1372；還缺哪一個就停下回報，由主 session 決定要不要先疊在它的分支上。核對 sd 寫的名稱還是原樣：`TaskMemberReads.overview`、`page_members`、`active_ids`、`member_directory.accounts`、`workload.TASK_WORKLOAD`、`frontend/src/features/admin/user-management/use-sort-focus.ts`。驗證：`pnpm check:specs`、`cd backend && uv run pytest tests/integration/task/test_task_member_overview.py` [@backend-developer]
- [ ] 1.2 `getTaskMemberOverview` 收 `sort`：`TK/schemas/members.py` 加 `MemberListSort` 與預設值，由 `TK/schemas/__init__.py` 匯出；`TK/router/members.py` 宣告參數；`TK/service/member_reads.py` 的 `overview` 收下它，這時還不影響順序。先寫 `BT/integration/task/test_task_member_sorting_access.py`：「名單以外的排序被拒絕」四種，`errors` 的 `code` 是 `literal_error`；八個值各回 `200`；沒帶時和 `joined_at.asc` 相同；「帶排序也拿不到別人的姓名」六種人。重新產生 `backend/openapi.json` 與 `docs/diagrams/architecture/api.openapi.json`（`cd backend && uv run python -m app.scripts.export_openapi`），確認和 api-contract 一致；不改 `frontend/`。驗證：該檔兩輪、`BT/unit/test_openapi.py`、「後端檢查」（等 1.1） [@backend-developer]
- [ ] 1.3 重新產生前端用戶端：`pnpm --filter frontend api:generate`，只提交 `frontend/src/api/generated/`；確認 `sort` 可省略、八個值和 api-contract 相同。驗證：「前端檢查」（等 1.2） [@frontend-developer]

## 2. 後端：真的排序（可和第 3 組平行）

- [ ] 2.1 新增 `TK/service/member_list_order.py` 的 `MEMBER_LIST_ORDER`，只收 `TaskMemberData`：固定在前的專案負責人、四個可選的欄位與同分十一項，照 sd §順序（D1、D2）。先寫 `BT/unit/task/test_member_list_order.py`：「相同時依看得到的內容」整張表，每一列把識別碼對調再比一次、每一欄兩個方向；「同一個人的兩列各自排」；兩位專案負責人彼此照選的排序；沒有值的列兩個方向都在最後；任意打亂輸入結果相同。驗證：該檔；「後端檢查」（等 1.2） [@backend-developer]
- [ ] 2.2 `TK/repository/memberships.py` 以 `list_members` 取代 `page_members`、拿掉 `MemberPage`；`TK/service/member_reads.py` 在同一個 `read_snapshot` 裡讀完、換成 `TaskMemberData`、排、切頁（D1、D3）；`active_ids` 的程式不改，只改說明。既有的 `BT/integration/task/test_task_member_overview.py` 只在同分的先後有寫到識別碼時改。先寫 `BT/integration/task/test_task_member_sorting.py`：`[03-03-S472]` 兩種 `Accept-Language`；`[03-03-S474]` 與 `[03-03-S483]` 用 #1327 的真的審核單位準備（`BT/support/review_units.py`）；`[03-03-S475]`；四欄兩個方向；`reviewAssignments` 在八種排序下相同；`offset` 超過總數是空頁、`total` 不變；句數第 1 頁與第 3 頁相同，150 位成員時讀帳號 2 句。新檔 `BT/integration/task/test_task_member_sorting_snapshot.py`：「讀取期間成員被改動」三種，用 `BT/support/pause.py` 停在讀完清單之後。驗證：以上與 `test_task_member_*.py`、`test_task_invitation*.py` 兩輪；拿掉快照時改名那一種會紅（試過、不提交）；「後端檢查」（等 2.1） [@backend-developer]
- [ ] 2.3 順序不多說（D2）：新增 `BT/integration/task/test_task_member_sorting_isolation.py`：`[03-03-S473]` 八種排序逐字比對，有帳號那一種的姓名分別排在最前與最後，邀請中與過期各一次；「已刪除的成員順序不透露原本是誰」，兩組放在兩個分開、全新的資料庫狀態，帳號以真的刪除端點刪除。驗證：該檔兩輪；**暫時讓邀請用帳號的姓名排、再暫時讓已刪除的帳號用資料庫的姓名或 Email 排，對應的那一則要轉紅**（試過、不提交，結果寫進回報）；「後端檢查」（等 2.2） [@backend-developer]
- [ ] 2.4 分派不變（D4）：先寫、預期直接通過：`BT/integration/task/test_task_publication_member_order.py` 的 `[03-03-S476]`，以八種排序各讀一次成員清單再開始正式標記，4 筆的分派逐筆寫定；`git diff --exit-code origin/main -- backend/app/modules/task/run_selection.py backend/app/modules/task/service/publication.py` 沒有差異。驗證：該檔兩輪；「後端檢查」（等 2.2） [@backend-developer]
- [ ] 2.5 量一次 1,000 列（成員資格 900、邀請 100，300 位審核員有審核單位）：用正式的程式，兩種資料庫、四欄各 5 次，記下讀取加排序的時間、事件迴圈最長停頓、1 分鐘平均負載，寫進 issue #1373。在負載低的 GitHub 主機上量；量測的程式與跑它的設定都不進這個 PR。**讀取加排序超過 0.5 秒就停下來回報**；停頓超過 100 毫秒只回報、照樣往下做。驗證：數字在 issue 上（等 2.2） [@backend-developer]
- [ ] 2.6 文件：依實作校正 `docs/diagrams/architecture/backend-modules.mdx`（sd §常駐文件異動），寫法照 `openspec/config.yaml` 的四條。驗證：`pnpm check:specs`（等 2.3、2.4） [@backend-developer]
- [ ] 2.7 重新產生 openapi.json 與前端型別並確認與 api-contract 一致：跑 `pnpm api:sync`，三處都沒有差異；有差異時只提交後端的兩個，用戶端交給前端開發者。驗證：沒有差異；「後端檢查」（等 2.6） [@backend-developer]

## 3. 前端（可和第 2 組平行）

- [ ] 3.1 網址與讀取：`MB/use-member-list-params.ts` 加 `sort`、`setSort`（D5），`MB/use-member-list.ts` 不是預設時才送；`TD/use-task-detail-params.ts` 導回概覽時一起拿掉 `mm_sort`。先改 `MB/use-member-list-params.test.tsx`：`[03-03-S479]` 兩種，整理完才讀；`[03-03-S478]` 選回預設時拿掉；換排序回第 1 頁、`mm_limit` 不變、取代歷史紀錄；別的參數保留。`MB/use-member-list.test.tsx`：送出的 `sort`、換排序時舊的列留著。`TD/use-task-detail-params.test.tsx`：審核員被導回時沒有 `mm_sort`，專案負責人切換分頁再回來時還在。驗證：三個檔；「前端檢查」（等 1.3） [@frontend-developer]
- [ ] 3.2 表頭與手機的排序按鈕：`MB/member-list-panel.tsx` 以 `ListSorting` 包住 `ListToolbar layout="sort-only"` 與表格；`MB/member-list-table.tsx` 用 `sortable`、四欄換成 `SortableHead`，`[&_th]:bg-transparent`，左右內距 14px（ui §元件樹）。先寫 `MB/member-list-sorting.test.tsx`：`[03-03-S471]` 四種一則參數化測試，斷言網址與送出的參數，另四欄沒有按鈕、沒有篩選；`[03-03-S481]` 中英文；`[03-03-S482]` 八種乘兩種語言一則參數化測試，含 `aria-sort`，剛進來、切換語言時不說；「換排序時焦點留在表頭」；「影響還在查時換排序」。驗證：該檔、`MB/member-list-panel.test.tsx`、`MB/member-list-paging.test.tsx`、`MB/member-list-table.test.tsx`；「前端檢查」（等 3.1） [@frontend-developer]
- [ ] 3.3 換排序失敗的焦點（D6）：把 #1372 的 `use-sort-focus.ts` 與它用到的判斷移到 `frontend/src/lib/use-sort-focus.ts`，由使用處給讀取的狀態與要聚焦的按鈕；使用者管理改用它。先寫 `frontend/src/lib/use-sort-focus.test.tsx`，再於 `MB/member-list-sorting.test.tsx` 加「換排序時讀取失敗」：焦點到「重試」、已移到別處時不動、第一次載入失敗與換頁失敗時不動。驗證：以上，與 `frontend/src/features/admin/user-management/` 的既有測試**不改也通過**；「前端檢查」（等 3.2） [@frontend-developer]

## 4. 前端：真的瀏覽器、樣式與文件

- [ ] 4.1 E2E：新增 `e2e/task-management/member-list-sorting.spec.ts`：`[03-03-S477]` 重新整理；`[03-03-S480]` 上一頁回到概覽；`[03-03-S473]` 點表頭後邀請排在 Email 的位置；「成員清單的排序按鈕只在手機出現」767 與 768；1470 中英文表格不左右捲，390 頁面沒有橫向捲動。不用固定的等待。驗證：該檔、`task-management/task-members.spec.ts`、`task-management/task-members-access.spec.ts`、`task-management/task-invitations.spec.ts`、`admin/user-list-sorting.spec.ts` 都通過，既有的四檔除了明確寫到順序的斷言以外不改；`pnpm --filter e2e test:static`（等 2.7、3.3） [@frontend-developer]
- [ ] 4.2 樣式比對：以真的 API 準備「[驗收] 成員排序」，跑 `node scripts/compare-prototype-impl.mjs openspec/changes/member-list-sorting/style-map.json --frontend <網址>`，需要時校正前端的 selector。量不到的照 ui §版面與控制項對照 逐條看，淺色與深色、中文與英文各一次。驗證：結束碼 0，回報輸出與看過的項目（等 4.1） [@frontend-developer]
- [ ] 4.3 驗收紀錄：`scenario-ledger.json` 拿掉 03-03-S471～S483 共 13 筆的移交；兩層以上都有測試的（S473）留一筆寫明由哪一層負責（`owner`）與理由。驗證：`pnpm check:scenarios --page 03-03` 對這 13 條沒有任何一行；`node scripts/check-scenario-coverage.mjs --check-input` 通過（等 4.1） [@frontend-developer]
- [ ] 4.4 文件：依實作校正 `docs/diagrams/architecture/frontend-routes.mdx`（ui §常駐文件異動，加上 `lib/use-sort-focus`），寫法照 `openspec/config.yaml` 的四條。驗證：`pnpm check:specs` 與 `node scripts/check-component-reuse.mjs`（等 4.1） [@frontend-developer]

## 5. 整合檢查

- [ ] 5.1 把 `origin/main` 合進分支：兩邊的內容都留，產生的檔案以 `pnpm api:sync` 重做；共用檔案在對方那邊有意義上的不同時停下來回報。跑「後端檢查」、「前端檢查」、`pnpm check:specs`、`pnpm exec openspec validate member-list-sorting --strict`；`git diff --name-only origin/main...HEAD` 沒有「不碰」的檔案；鎖定檔沒有因本單改變。完整的測試以 PR 的 CI 確認（等 4.2、4.3、4.4） [@frontend-developer]

## Workflow follow-up

- 第 2 組完成後審查後端那一半，第 3 組完成後審查前端那一半；第 4、5 組完成後再審一次，然後驗收。
- 歸檔時由 `ops` 改 `docs/specs/03-task-management/index.mdx` 的 03-03 那一列。
- 歸檔時 `task-members` 以 #1327 合併後的主規格為底核對四條 MODIFIED；`task-publication` 的那一條也核對 #1406 有沒有改過。
- `sortable` 固定替每格表頭塗底色，已有兩張列表在使用處改回；要不要改共用元件另開單，由主 session 決定。
