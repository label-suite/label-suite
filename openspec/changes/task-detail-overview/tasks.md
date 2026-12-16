# Tasks

目標是交付規格 03-03 第 1–28、48–73、240–241 列與 S331–S335，共 61 條驗收標準（clarification Q1），以及移交進來的 07-01-S11、07-02-S23、S24、S25、07-03-S09、06-02-S42、S44、S64、S81、03-01-S50、S51、S53、S64、S67、03-02-S203 與「24 小時內重送拿回已封存任務時顯示找不到」。clarification §移出本次的驗收標準 列出的 Scenario 只驗本單那一半（design D12）。依據的文件：

- 行為：本 change 的 spec delta `specs/task-detail/`、`specs/task-overview/`、`specs/workspace-tabs/`、`specs/frontend-routing/`、`specs/frontend-i18n/`、`specs/component-gallery/`
- 請求、回應與錯誤碼：[api-contract.md](./api-contract.md)
- 做法：[design.md](./design.md) 與 [system-design.md](./system-design.md)
- 元件位置、狀態、文案與版面：[ui-design.md](./ui-design.md)
- 裁定：[clarification.md](./clarification.md)

下文的「D」指 design.md 的決策，「Q」「P」指 clarification，「sd」指 system-design，「ud」指 ui-design，「ac」指 api-contract。

共同約定：

- **開工前**在此 worktree 執行一次 `pnpm install`。Python 用 `uv`、JavaScript 用 `pnpm`；不得出現 `npm install` 或 `pip install`。本單不新增任何套件。
- **TDD**：每個 task 先寫失敗的測試，確認紅燈是因為預期的行為還沒做，再實作到通過；測試與實作在同一個 task 交付。路徑相對於 repo 根目錄；後端指令在 `backend/` 執行。
- **驗收 ID**：完整驗證某條驗收標準 Then 的測試，標題或 docstring 開頭帶 `[03-03-S<n>]`（移交進來的用各自的 ID）；spec 裡沒有規格 ID 的 Scenario 不帶 ID，標題寫 spec 的 Scenario 名稱。D12 表裡的 Scenario 照樣帶 ID，由 6.5 在 ledger 標 `partial`。`07-02-S64` 不帶 ID（Q13）。同一個 ID 原則上只在一層帶；兩層都完整驗時由 6.5 加 `owner`。
- **測試層**依 testing-agent-rules T1：後端 unit 放 `backend/tests/unit/task/`，integration 放 `backend/tests/integration/task/`（06-02-S64 放 `backend/tests/integration/account/`）；前端測試與原始碼同目錄，經真 router 的頁面測試放 `frontend/src/app/`；E2E 放 `e2e/task-management/`。
- **後端全套檢查**（1.5 與 7.1 跑）：
  1. SQLite：`cd backend && uv run pytest -m 'not redis and not lint'`，回報摘要與 skipped 數
  2. PostgreSQL：同上加 `TEST_DATABASE_URL`，0 skipped
  3. `uv run ruff check . && uv run ruff format --check .`
  4. `uv run mypy --strict app tests/support`
  5. `uv run pytest -m lint -p no:xdist tests/lint`
  6. 後端契約漂移：`cd backend && uv run python -m app.scripts.export_openapi && git diff --exit-code -- openapi.json ../docs/diagrams/architecture/api.openapi.json && test -z "$(git status --porcelain -- openapi.json ../docs/diagrams/architecture/api.openapi.json)"`
  7. 前端型別漂移（repo 根目錄）：`pnpm --filter frontend api:generate && git diff --exit-code -- frontend/src/api/generated && test -z "$(git status --porcelain -- frontend/src/api/generated)"`

  第 6、7 項第一次一定有差異，那些就是 1.5 要提交的檔案；提交後再跑要沒有差異。

- **前端全套檢查**（每個前端組提交前都跑）：`pnpm --filter frontend lint`、`pnpm --filter frontend typecheck`、`pnpm --filter frontend test`、`pnpm --filter frontend build`。
- **埠**：不得連或占用 `5432`、`6379`、`4331`、`5173`、`8000`。E2E 一律帶 `E2E_BASE_URL=http://localhost:5763 E2E_API_URL=http://localhost:8763`，跑之前以 `lsof` 確認兩個埠空著，被占用就換。
- **檔案大小**：後端守 B11（400 計數行，`backend/tests/unit/test_size_limits.py`），不新增 `EXEMPTIONS`；`router.py` 超過時依 D1 拆成套件。前端守 `code-size-limits`（300 行），依 ud §元件樹 已列的子元件拆檔；元件展示頁的新區塊放 `navigation-sections.tsx`（D9）。函式長度與複雜度同樣守 `code-size-limits`。
- **常駐文件**：`backend-modules.mdx`、`error-codes.mdx`、`endpoint-authorization.mdx`、`frontend-routes.mdx` 在規劃階段已寫進「規劃」的內容。各 task 的「依實作校正」是把與實際不符的地方改成實際、把「規劃」改成現況，一致就不動。照 `openspec/config.yaml` context 的四條寫法約束：正文只寫現況，不寫 issue 編號與決議代號；在 §決策紀錄 **新增一列**（日期是實作當天，寫「已落地並依實作校正」與改了哪幾節），不改 2026-12-16 的規劃列。動到 `docs/` 時跑 `pnpm check:specs` 與 `node scripts/check-citations.mjs --strict`；不在 worktree 跑 `pnpm exec notecraftapp build`。
- **共用層**：本單改 `frontend/src/components/ui/`（新增 `breadcrumb.tsx`、`content-tabs.tsx` 加方向鍵）、`frontend/src/features/app-shell/workspace-tabs/`（D2、D3）與 `frontend/src/app/router.tsx`（新路由）；不改 `backend/app/core/`、`frontend/src/app/query-client.ts`、`frontend/src/lib/`（語言檔與 `lib/i18n/index.ts` 的登記除外）。本單因此不與其他動到這些共用層的產品單並行。
- **提交**：每組完成、通過該組的檢查後提交，以 `git commit -o <該組的路徑>` 指定檔案；該組要能單獨 build、測試全綠。不得用 `git stash`、`git reset --hard` 或 `--amend`；commit 帶 `Co-Authored-By` trailer。
- **範圍**：不改 `docs/specs/`、`docs/specs/00-prd.mdx`、`design/prototype/`、`design/system/tokens/`。`design/system/` 只改 `components/breadcrumb.md`、`components/content-tabs.md`、`screen-inventory.md`、`MASTER.md`（3.1、3.2）。例外：ops 在歸檔前依 `AGENTS.md` §Spec delivery progress 改 `docs/specs/03-task-management/index.mdx` 的實作進度格（8.2）。

## 1. 後端：讀取任務詳情

- [ ] 1.1 狀態轉換共用（sd §元件清單「常數」與 `service/listing.py` 兩列）：把 `backend/app/modules/task/service/listing.py` 私有的 `_status` 移到 `backend/app/modules/task/statuses.py` 成為公開的 `as_task_status(stored)`，`service/listing.py` 改呼叫它，行為不變。先寫 `backend/tests/unit/task/test_statuses.py`（已有就擴充）：五個資料庫值各轉成對應的 `TaskStatus`、認不得的值丟錯，與 `stage_of` 組合後 `draft` → `None`、兩個試標狀態 → `dry_run`、正式標記中與已完成 → `official_run`。驗證：`cd backend && uv run pytest tests/unit/task/test_statuses.py tests/integration/task/test_task_list_payload.py`；`uv run mypy --strict app`。[@backend-developer]
- [ ] 1.2 讀任務與組回應（sd §元件清單 Repository、Schemas、Service 三列、§欄位遮蔽與測試集答案隔離；ac §Response）：
  - `backend/app/modules/task/repository/listing.py` 加 `TaskRepository.find_detail(task_id)` 與 frozen dataclass `TaskDetailRow`（`id`、`name`、`status`；條件 `archived_at IS NULL`），由 `repository/__init__.py` 匯出。
  - 新增 `backend/app/modules/task/schemas/detail.py`（`TaskDetailData`、`TaskViewerData`，繼承 `ResponseModel`，明列欄位）與 `backend/app/modules/task/service/detail.py`（`TaskDetailService.get(grant)`、依賴工廠 `get_task_detail_service`；`roles` 依 `TASK_ROLES` 順序取自 `grant.task_roles`；三個布林各以 `Authorizer.task_cells(key)` 加 `TaskCells.allows(grant.task_roles)`；讀不到任務丟 `NotFoundError`；只讀、不 commit），由 `service/__init__.py` 匯出。
  - 先寫測試：新增 `backend/tests/integration/task/test_task_detail_service.py`（真 async session，不經 HTTP）：草稿任務的專案負責人得到 spec「專案負責人看得到六個分頁」的 `data`；審核員三個布林皆否；兼任兩者時 `roles` 依序兩個；專案負責人的「編輯任務設定」「管理任務成員與任務角色」兩格關掉時兩個布林為否；`task.lifecycle.manage` 恆為否；授權之後任務才被封存時丟 `NotFoundError`；讀格丟錯時錯誤往上傳、不回否。
  - 驗證：`cd backend && uv run pytest tests/integration/task/test_task_detail_service.py tests/unit/test_size_limits.py`；`uv run mypy --strict app`。[@backend-developer]
- [ ] 1.3 端點 `getTask`（sd §權限檢查點、§交易與 session；ac §getTask 全節；D1；spec `task-detail`「讀取任務詳情只回任務的識別、狀態與呼叫者自己的權限」「沒有生效角色的人與不存在的任務得到同一個找不到」「有角色但檢視任務詳情那一格不通過的人得到無權限」「讀取任務詳情的其他錯誤」）：
  - `backend/app/modules/task/router.py` 加 `get_task`（`GET /tasks/{taskId}`，依賴 `require_permission(PermissionKey.TASK_DETAIL_VIEW, task_id_param="taskId")`，`Cache-Control: private, no-store`，docstring 不寫內部名稱）；超過 B11 時依 D1 拆成 `backend/app/modules/task/router/` 套件，路徑與 operationId 不變。`backend/app/main.py` 的 `OPENAPI_TAGS` 中 `task` 的說明改成涵蓋任務詳情（sd §元件清單「Router 組裝」）。
  - 先寫測試：新增 `backend/tests/integration/task/test_task_detail.py`（`200` 的完整 `data` 與欄位集合、`Cache-Control`、成功的 `message` 與 `Content-Language: en`、不認得的查詢參數被忽略、405 用 `PUT`）、`test_task_detail_authz.py`（`404` 一組：不存在、已封存、`not-a-uuid`、從來不是成員、邀請中、已停用、已移除、沒有任務角色的系統管理員，兩兩比對回應本文除 `traceId` 與 `timestamp` 外相同；資源條件：任務 A 的專案負責人讀任務 B 回 `404`；`403` 一組：只有標記員、矩陣把標記員那一格存成開、審核員那一格關掉，`data` 為 `null`、本文不含任務名稱與 `annotator`、`task.detail.view`；聯集：專案負責人那一格關掉而審核員那一格開著時 `200`；`401` 沒有 cookie；讀格失敗回 `500 INTERNAL_ERROR`）、`test_task_detail_isolation.py`（Hard Rule 6 負向：任務的資料集與標準答案種入 `GOLD-CANARY-6610`，兼任標記員與審核員的人 `200` 的本文找不到它，`data` 的鍵恰為 allowlist）。三支在 SQLite 與 PostgreSQL 都跑。
  - 依實作校正常駐文件：`docs/diagrams/architecture/backend-modules.mdx`（§task 開頭段、分層表、§03-03 任務詳情、§已知限制；`as_task_status` 與 `OPENAPI_TAGS` 的「常數」列，sd §常駐文件異動 末段）、`error-codes.mdx`（`NOT_FOUND`、`AUTH_REQUIRED`、`PERMISSION_DENIED`、`INTERNAL_ERROR` 的端點欄）、`endpoint-authorization.mdx`（§端點 開頭段與 `getTask` 列、§已知限制）。
  - 驗證：兩種資料庫各跑 `cd backend && uv run pytest tests/integration/task/ tests/unit/test_size_limits.py -m 'not redis'`（既有任務列表、建立與封存測試照舊全綠）；`uv run mypy --strict app`；`pnpm check:specs`、`node scripts/check-citations.mjs --strict`。[@backend-developer]
- [ ] 1.4 06-02-S64 補帶 ID 的測試（issue #763「06-02-S64 補測試」；`openspec/specs/user-management`「Seeder 管理員不能被停用、降級或移除保護」）：先確認 06-01 的 Seeder 保護已涵蓋三種操作（既有 `test_user_update_rules.py`、`test_user_account_status.py`、`test_user_delete.py`），再新增 `backend/tests/integration/account/test_seeder_admin_not_removable.py`，一支以 `[06-02-S64]` 開頭的測試：系統管理員對 Seeder 管理員依序送出降級（`PUT /api/v1/users/{id}` 改成平台成員）、停用與刪除，三次都回 `409 ACCOUNT_SEEDER_PROTECTED`，之後讀回帳號仍是啟用的系統管理員、Seeder 身分不變。若任何一種沒有被擋下，停下回報（那是規格缺口，不在本單修）。驗證：兩種資料庫各跑 `cd backend && uv run pytest tests/integration/account/test_seeder_admin_not_removable.py`；`pnpm check:scenarios --page 06-02` 不再把 `06-02-S64` 列為 unmatched。[@backend-developer]
- [ ] 1.5 重新產生 `backend/openapi.json`、`docs/diagrams/architecture/api.openapi.json` 與前端型別（`frontend/src/api/generated/`），確認 `getTask` 的路徑、operationId、`TaskDetailData`、`TaskViewerData` 的欄位與 nullable、`401`／`403`／`404`／`500` 的錯誤外層與 ac §getTask 一致，`getGetTaskQueryKey` 與 `useGetTask` 已生成。驗證：共同約定的後端全套檢查七項。[@backend-developer]

## 2. 前端：工作頁籤的宣告與單一任務名稱

- [ ] 2.1 宣告的兩項擴充（D2；spec `workspace-tabs`「頁面種類由各頁宣告」）：修改 `frontend/src/features/app-shell/workspace-tabs/declaration.ts`（`taskIdParam: string | { query: string }`；`ChipRule.numbered`，讀取時驗證 `prefix`、`chip`、`name`）與 `tab-model.ts`（`displayFor` 先比完整值、再比 `numbered`、最後 `fallback`，插值 `numbered.name`；`taskIdFor` 依型別讀路徑參數或查詢參數，呼叫端一併傳網址），以及呼叫 `taskIdFor` 的 `open-tab.ts`、`reconcile-location.ts`。先寫測試：`declaration.test.ts` 加「`{ query }` 與 `numbered` 讀得進來」「`numbered` 缺欄位時整個宣告無效」；`tab-model` 的測試（`open-tab.test.ts` 或新增 `tab-model.test.ts`）加 spec「任務編號取自查詢參數」「帶回合數的參數值選出帶數字的小標籤」（`r3`、`official`、`r0`、`rx`）；既有夾具的宣告與測試照舊全綠。驗證：`pnpm --filter frontend test src/features/app-shell`；前端全套檢查。[@frontend-developer]
- [ ] 2.2 任務名稱改成一個（D3；spec `workspace-tabs`「對象名稱查不到時退回且太長時截斷」「英文介面的小標籤與頁面名稱」「頁籤保存的內容不含作答或答案」）：修改 `frontend/src/features/app-shell/workspace-tabs/tab-model.ts`（`TaskName` 改成 `string | null`）、`tab-title.ts`（`resolveTaskName` 不看語言）、`tab-flags.ts`（`TaskNameReport = { name: string } | "unavailable"`）、`serialization.ts`（`FORMAT_VERSION = 2`、單一名稱的讀寫）、`store.ts`、`features/app-shell/index.ts`，以及夾具 `frontend/src/pages/dev-tab-fixtures/dev-tab-fixture-page.tsx`、`fixture-store.ts`、`fixture-routes.tsx` 改成回報單一名稱。先寫測試：`tab-title.test.ts` 改成「回報的名稱 → 記下的名稱 → 任務編號 → 頁面種類名稱」與「切成英文時名稱不變」；`store.test.ts` 的保存欄位斷言改成單一名稱、加「第 1 版的保存資料當成沒有資料」；`frontend/src/app/workspace-tabs/` 下用到英文名的頁面測試改寫。驗證：`pnpm --filter frontend test src/features/app-shell src/app/workspace-tabs src/pages/dev-tab-fixtures`；`E2E_BASE_URL=http://localhost:5763 E2E_API_URL=http://localhost:8763 pnpm --filter e2e test app-shell/workspace-tabs.spec.ts`（英文名的斷言改成單一名稱）；前端全套檢查。[@frontend-developer]

## 3. 前端：共用原語（可平行）

- [ ] 3.1 Breadcrumb 原語（D9；ud §元件樹 `Breadcrumb` 列；spec `component-gallery`「展示頁列出每個宣告的項目」的 Breadcrumb 區塊）：新增 `frontend/src/components/ui/breadcrumb.tsx` 與 `breadcrumb.test.tsx`（`nav` 的可存取名稱、最後一節 `aria-current="page"`、單行截斷時 `textContent` 與 `title` 是完整文字、分隔符 `aria-hidden` 且內容由使用處給、`BreadcrumbLink asChild` 包 router 的 `Link`）。元件展示頁：新增 `frontend/src/pages/dev-gallery/navigation-sections.tsx`（Breadcrumb 區塊，固定的 36 字元示意編號），在 `variant-catalog.ts` 的 `gallerySections` 把它排在 Sheet 與 Content Tabs 之間；`completeness.test.tsx` 的原語對照加 `breadcrumb.tsx`、區塊數與順序改成 27 個；`gallery-nav.test.tsx` 的目錄斷言跟著改。同步 `design/system/components/breadcrumb.md`「程式實作」、`design/system/screen-inventory.md` 的 Breadcrumb 列、`design/system/MASTER.md` 的對照表。驗證：`pnpm --filter frontend test src/components/ui/breadcrumb.test.tsx src/pages/dev-gallery`；`node scripts/check-component-reuse.mjs`；前端全套檢查。[@frontend-developer]
- [ ] 3.2 Content Tabs 的方向鍵巡覽（D9；ud §元件樹 `TaskDetailTabs` 列；spec `component-gallery`「Content Tabs 區塊展示方向鍵巡覽」、`task-detail`「分頁列可以用方向鍵移動」）：修改 `frontend/src/components/ui/content-tabs.tsx`（`ContentTabs` 的可選 `arrowKeys`，只對連結型；roving `tabIndex`；左右鍵移動焦點並觸發點擊、頭尾循環、有修飾鍵不處理；選中的分頁 `scrollIntoView({ block: "nearest", inline: "nearest" })`）。先寫 `content-tabs.test.tsx` 的新案例（只有選中的 `tabIndex` 為 0、右鍵到下一個並觸發點擊、最後一個回到第一個、`Alt`＋右鍵不處理、選中的分頁呼叫了 `scrollIntoView`、不帶 `arrowKeys` 時行為與現在相同）。元件展示頁的 Content Tabs 區塊加方向鍵樣本（`variant-catalog.ts` 的 `contentTabs.sample` 加一個值，`completeness.test.tsx` 的「Content Tabs 區塊展示連結型與按鈕型」旁加「Content Tabs 區塊展示方向鍵巡覽」）。同步 `design/system/components/content-tabs.md` 的「程式實作」。驗證：`pnpm --filter frontend test src/components/ui/content-tabs.test.tsx src/pages/dev-gallery`；前端全套檢查。[@frontend-developer]

## 4. 前端：任務詳情的外殼

- [ ] 4.1 語言檔 `taskDetail`（D10；ud §文案 全部字面，含「待維護者確認」的列；spec `frontend-i18n`「介面文字只取自語言檔」）：新增 `frontend/src/lib/i18n/locales/zh-TW/taskDetail.json` 與 `en/taskDetail.json`（標頭、分頁、整頁與分頁狀態、找不到與無權限、審核員導回通知、瀏覽器標題的頁名、概覽全部字面，含沒有回合資料時的不帶數字句子），在 `frontend/src/lib/i18n/index.ts` 登記成啟動時載入。先寫測試：`frontend/src/lib/i18n/index.test.ts` 加 spec「任務詳情的語言檔啟動時就在」；`locales.test.ts` 的鍵集一致涵蓋十二組。驗證：`pnpm --filter frontend test src/lib/i18n`；前端全套檢查。[@frontend-developer]
- [ ] 4.2 網址狀態（D7；ud §網址狀態；spec `task-detail`「網址只記檢視座標且無效值安靜退回」「審核員直連成員管理時導回概覽並改寫網址」「切換分頁在頁內進行並重新檢查權限」）：新增 `frontend/src/features/task-management/task-detail/use-task-detail-params.ts` 與 `use-task-detail-params.test.tsx`：無效 `tab` 與 `tab=overview` 以 `replace` 拿掉；切分頁以 `push`；`ap_stage` 只留 `official` 與 `r` 加正整數；`mm_`、`ap_`、`ar_`、`wl_` 字首與 `section` 以 `replace` 拿掉；角色不含專案負責人時拿掉 `tab=member-management`、`mm_page`、`mm_limit` 並呼叫一次 `notify`，角色未知前不改寫；寫入保留不認識的參數與順序；網址只有座標。驗證：`pnpm --filter frontend test src/features/task-management/task-detail`。[@frontend-developer]
- [ ] 4.3 讀取任務詳情（D5、D6；ac §前端呼叫的期待；spec `task-detail`「整頁與分頁的載入失敗各自呈現並以重試重新讀取整頁」）：新增 `frontend/src/features/task-management/task-detail/use-task-detail.ts` 與 `use-task-detail.test.tsx`（MSW）：沒有 `task_id` 時是 `notFound` 且不送請求；`200` → `ready`；`404 NOT_FOUND` → `notFound`；`403 PERMISSION_DENIED` → `denied`；其他失敗 → `error`；以 `classifyRejection` 分類；`403`、`404` 後 `getGetTaskQueryKey(taskId)` 的快取被移除；檢查鍵改變時重讀一次、重讀期間保留上一次的資料；視窗回焦不重讀；`retryAll` 重讀所有以 `/api/v1/tasks/{taskId}` 開頭的查詢、不呼叫 `window.location.reload`。由 `features/task-management/task-detail/index.ts` 與 `features/task-management/index.ts` 匯出。驗證：`pnpm --filter frontend test src/features/task-management/task-detail`。[@frontend-developer]
- [ ] 4.4 標頭、分頁列與分頁外框（ud §元件樹 `TaskDetailView` 以下到 `TabNotAvailable`、`TaskPageLoadError`、§畫面狀態、§版面與控制項對照；spec `task-detail`「共用任務標頭」「六個分頁依角色出現且順序固定」「分頁列可以用方向鍵移動」「尚未開放的分頁只顯示一句暫時說明」「任務詳情的載入中顯示骨架」「整頁與分頁的載入失敗各自呈現並以重試重新讀取整頁」）：新增 `frontend/src/features/task-management/task-detail/` 的 `stage-label.ts`、`task-detail-header.tsx`（用 3.1 的 `Breadcrumb`，找不到、無權限、整頁失敗與第一次載入時的標頭變化）、`task-detail-tabs.tsx`（用 3.2 的 `arrowKeys`；可見性只看 `viewer.roles`）、`tab-panel-frame.tsx`、`tab-load-error.tsx`、`tab-not-available.tsx`、`task-page-load-error.tsx`、`task-detail-view.tsx`，各有同目錄的 `*.test.tsx`：h1 與階段文字、麵包屑與 S334 的完整編號、標頭內沒有按鈕、六個與五個分頁的順序、`manage members` 那一格關掉時分頁仍在、方向鍵切換、第一次載入時分頁列是骨架且沒有 `tab`、切分頁時標頭與分頁列照常、五個分頁的暫時說明不帶按鈕與表格、分頁外框的錯誤狀態與重試（`[03-03-S49]`；切到概覽正常顯示 `[03-03-S50]`，本次沒有自己讀取的分頁，這兩條只在元件層驗）、整頁失敗的三段字面。驗證：`pnpm --filter frontend test src/features/task-management/task-detail`；前端全套檢查。[@frontend-developer]
- [ ] 4.5 頁面、路由與頁籤標記（D2、D4、D6；ud §頁面與路由、§進入、離開與返回；spec `task-detail`「直接打開進不去的任務詳情時帶回任務列表」「已經開著的任務詳情失權時留在本頁顯示無權限面板」「找不到任務時標頭不顯示任務名稱」「任務詳情是一種以完整檢視狀態去重的工作頁籤」，`frontend-routing` 兩條）：
  - 新增 `frontend/src/pages/task-management-task-detail/`：`index.ts`、`task-detail-page.tsx`（瀏覽器標題固定「Label Suite — 任務詳情」、`BlockedScreen` `headingLevel={2}`、`notify={showToast}`）、`shown-tasks.ts`、`use-task-detail-tab-marks.ts`。
  - `frontend/src/app/router.tsx` 的 `taskManagementRoutes()` 加 `/task-management/task-detail`：`navKey: "taskManagement"` 與 D2 的 `workspaceTab` 宣告。
  - 先寫測試（經真 router 與外殼，MSW）：新增 `frontend/src/app/task-detail-page.test-helper.tsx` 與 `task-detail-page.test.tsx`（`200` 畫出概覽、瀏覽器標題兩種語言、頁籤標題「詳情 <名稱>」、讀取前頁籤名稱是任務編號、切分頁重讀一次、上一頁回到前一個分頁）、`task-detail-page.access.test.tsx`（直接打開 `403` → 頁籤被移除、網址到任務列表、任務列表收到 `taskDetailDenied`、已開著的任務列表頁籤被切過去；重新整理後 `403` 也算直接打開；顯示過之後 `403` → 無權限面板、頁籤被標成 blocked、回焦不重讀；`404` 與沒有 `task_id` → 找不到、標頭只剩「任務詳情」與「任務管理」；顯示過之後 `404` → 找不到）、`task-detail-page.tabs.test.tsx`（`ap_stage` 的三種小標籤、同一任務不同檢視狀態是不同頁籤、側欄目前位置是任務管理）；`router.test.tsx` 加 spec「任務詳情的瀏覽器標題」「正式建置含任務詳情」。
  - 依實作校正 `docs/diagrams/architecture/frontend-routes.mdx`（§路由 開頭段與任務詳情列、任務列表列、路由 handle 的宣告、§頁面與功能元件、§已知限制）。
  - 驗證：`pnpm --filter frontend test src/app src/pages/task-management-task-detail`；前端全套檢查；`pnpm check:specs`、`node scripts/check-citations.mjs --strict`。[@frontend-developer]

## 5. 前端：概覽

- [ ] 5.1 概覽的推導規則（D8；ud §誠實的空值、§文案「概覽」；spec `task-overview` 全部 Requirement）：新增 `frontend/src/features/task-management/task-detail/overview/overview-model.ts` 與 `overview-model.test.ts`：五個狀態 × 「含專案負責人」「只有審核員」各一例，斷言四節點位置、判定框字面鍵（沒有回合資料時不帶數字）、四張數字卡都是 `—`、樣本池只有「總筆數 —」、按鈕清單與變體（草稿「新增試標回合 R1」、試標中「新增試標回合」、等待 IAA 確認三顆且「退回草稿」是次要、正式標記中「標記完成」、已完成沒有按鈕）、全部停用、說明鍵（推進操作尚未開放／只有專案負責人能操作）、「（唯讀）」只給審核員、條件清單位置只給專案負責人、回合歷程的兩種空白說明；與 `stage-label.ts` 用同一個對照。驗證：`pnpm --filter frontend test src/features/task-management/task-detail/overview`。[@frontend-developer]
- [ ] 5.2 概覽元件（ud §元件樹 `OverviewTab` 以下、§元件與 design token、§響應式與 a11y；spec `task-overview` 全部 Requirement）：新增 `frontend/src/features/task-management/task-detail/overview/` 的 `overview-tab.tsx`、`overview-section.tsx`、`stage-stepper.tsx`（`aria-hidden`）、`decision-box.tsx`、`overview-metrics.tsx`（4 × `Metric`）、`sample-pool-split.tsx`（`role="img"`「資料分配比例」）、`next-step-card.tsx`（`aria-describedby` 指向看得見的說明、`Tooltip` 只給審核員）、`condition-list.tsx`（Lucide `Check`／`Circle`／`Info`，`aria-hidden`，看得見的狀態字）、`trial-round-table.tsx`（沒有列時只畫說明；有列的版面留給 #768，本次只驗空白）、`overview-skeleton.tsx`，各有同目錄的 `*.test.tsx`：六塊的順序、沒有徽章與附註（S67）、沒有設定與達標條件區塊（S22、S23）、四節點停點（S66 與已完成）、草稿的概覽（S56）、停用按鈕按了不送請求、審核員沒有條件清單（S64）、條件三種圖示與文字且未滿足不是叉（`[03-03-S63]`，以固定的元件 props 驗，只在元件層）、Hard Rule 6 負向（兼任標記員的審核員在概覽的文字找不到 `GOLD-CANARY-6610`，由 MSW 的其他端點種入也不會出現）。`TabPanelFrame` 在概覽時放 `OverviewTab`。驗證：`pnpm --filter frontend test src/features/task-management/task-detail`；`node scripts/check-component-reuse.mjs`；前端全套檢查。[@frontend-developer]

## 6. E2E 與 ledger

- [ ] 6.1 E2E 的資料工具（D11）：`e2e/shared/task_db.py` 加 `set-member` 指令（`--task`、`--email`、`--role`、`--status` 為 `active`／`invited`／`deactivated`／`removed`，或 `--drop` 移除整筆），`e2e/shared/tasks.ts` 加對應的 `setTaskMember`；新增 `e2e/shared/task-detail-page.ts`（開頁、讀標頭、分頁列與概覽的 locator）。驗證：`E2E_BASE_URL=http://localhost:5763 E2E_API_URL=http://localhost:8763 pnpm --filter e2e test task-management/task-list`（既有旅程照舊全綠）；`pnpm --filter e2e test:static`。[@frontend-developer]
- [ ] 6.2 任務詳情的主旅程：新增 `e2e/task-management/task-detail.spec.ts`：`[03-03-S01]`、`[03-03-S02]`、`[03-03-S03]`、`[03-03-S04]`、`[03-03-S08]`–`[03-03-S13]`、`[03-03-S15]`–`[03-03-S24]`、`[03-03-S25]`–`[03-03-S28]`（外殼與網址那一半）、`[03-03-S48]`、`[03-03-S51]`、`[03-03-S52]`（375、768、1440）、`[03-03-S53]`、`[03-03-S55]`–`[03-03-S62]`、`[03-03-S64]`–`[03-03-S73]`（各取本單那一半）、`[03-03-S240]`、`[03-03-S241]`、`[03-03-S331]`–`[03-03-S335]`；狀態用 `task_db.py add --status` 造五種任務。驗證：`E2E_BASE_URL=http://localhost:5763 E2E_API_URL=http://localhost:8763 pnpm --filter e2e test task-management/task-detail.spec.ts`。[@frontend-developer]
- [ ] 6.3 進不來的旅程：新增 `e2e/task-management/task-detail-access.spec.ts`：`[03-03-S05]`、`[03-03-S06]`、`[03-03-S07]`（審核員開著頁、`set-member` 改成標記員、切分頁）、`[03-03-S14]`、`[03-03-S54]`、整頁載入失敗（以 `page.route` 讓 `getTask` 回 `500` 一次，「重試」後畫出概覽、瀏覽器沒有重新整理）（`set-member --drop` 後重新整理）；`[06-02-S42]`、`[06-02-S44]`、`[06-02-S81]`（`set-task-cell` 把標記員那一格存成開）；`[07-03-S09]`（標記員兼「檢視任務列表」那一格關掉，最後落在儀表板）；`[03-01-S53]`、`[03-01-S64]`；#721 的兩種整頁畫面（找不到與無權限）以真實頁面各觸發一次；「重送拿回已封存的任務時顯示找不到」（以 `task_db.py add --archived` 造出封存任務、用新增任務的成功導向網址打開）。驗證：同 6.2 指令跑這支。[@frontend-developer]
- [ ] 6.4 工作頁籤的旅程：新增 `e2e/task-management/task-detail-tabs.spec.ts`：#725 的真實路由頁籤旅程（從任務列表開啟、同一檢視狀態去重、切走切回依網址還原、失權時頁籤留著顯示無權限）；`[07-01-S11]`；`[07-02-S23]`、`[07-02-S24]`（頁籤標題帶任務名稱，登出或登入失效後找不到它）；`[07-02-S25]`；`[03-01-S50]`、`[03-01-S51]`、`[03-01-S67]`（390 寬）；`[03-02-S203]`（完成新增任務的建立後到達任務詳情頁籤與畫面，沿用 `e2e/shared/task-new-page.ts`）；任務詳情的三種小標籤以 `ap_stage` 帶入（不帶 `[07-02-S64]`）。驗證：同 6.2 指令跑這支與 `app-shell/workspace-tabs.spec.ts`。[@frontend-developer]
- [ ] 6.5 `scenario-ledger.json`（D12；clarification §移出本次的驗收標準）：依 D12 的表加 `status: "partial"` 的項目，`note` 寫明本單驗到哪裡、餘下哪一半與接手 issue；把指向 #763 的 `07-02-S23`、`07-02-S24`、`07-02-S25`、`06-02-S42`、`06-02-S44`、`06-02-S81`、`03-01-S50`、`03-01-S51`、`03-01-S53`、`03-01-S64`、`03-01-S67`、`03-02-S203` 整筆移除（6.2–6.4 已帶 ID 完整驗證）；兩層都完整驗同一個 ID 的情形加 `owner`（以實際標註為準）；`07-02-S64` 不動。驗證：`node scripts/check-scenario-coverage.mjs --check-input` 通過；`pnpm check:scenarios --page 03-03 --kind NO_OWNER,OWNER_UNTAGGED,OWNER_NOT_NEEDED,MALFORMED,UNKNOWN_ID`、`--page 03-01`、`--page 03-02`、`--page 06-02`、`--page 07-01`、`--page 07-02`、`--page 07-03` 同樣的 kind 都回報 0 個 finding，61 條與移交的 ID 都對得到測試。[@frontend-developer]

## 7. 整合檢查

本組只做跨組的整合檢查，不補前面各組欠的測試或文件。

- [ ] 7.1 後端整體：共同約定的後端全套檢查七項，PostgreSQL 回合 0 skipped；`git diff --stat origin/main...HEAD -- backend/app/core` 沒有任何檔案。[@backend-developer]
- [ ] 7.2 前端與 E2E 整體：前端全套檢查四項與前端契約漂移檢查；`E2E_BASE_URL=http://localhost:5763 E2E_API_URL=http://localhost:8763 pnpm --filter e2e test` 全套旅程；`pnpm --filter e2e test:static`；`node scripts/check-component-reuse.mjs`、`pnpm check:specs`、`node scripts/check-citations.mjs --strict`、`pnpm exec openspec validate task-detail-overview --strict` 都通過；`git diff --stat origin/main...HEAD -- design/prototype design/system/tokens docs/specs ':(exclude)docs/specs/03-task-management/index.mdx'` 沒有任何檔案；`git diff --stat origin/main...HEAD -- frontend/src/app/query-client.ts frontend/src/lib ':(exclude)frontend/src/lib/i18n'` 沒有任何檔案。[@frontend-developer]

## 8. 歸檔前的交接

驗收通過、`/opsx:archive` 之前由 ops 完成，與歸檔同一張 PR。

- [ ] 8.1 移交清單寫進接手 issue 的本文（clarification Q2、Q3、Q4、Q5、§移出本次的驗收標準；D12）：
  - #764：S27、S48、S49、S51、S53 在設定分頁的那一半；把設定分頁的暫時說明換成內容；分頁參數 `section` 在 `use-task-detail-params.ts` 登記；設定分頁的「編輯」依 `viewer.canEditSettings`、審核員不出現「編輯」。
  - #766：S55、S71 的成員管理頁碼；`mm_` 參數登記與 `lib/use-page-params`；成員管理的按鈕依 `viewer.canManageMembers`。
  - #768：S12、S66 的「· 第 N 回合」；S15、S18、S20、S21、S24、S58–S62、S68、S240、S241、S331；`getTask` 以新增欄位補回合、試標輪、IAA 與正式標記池；啟用 `task.lifecycle.manage`；拿掉「推進操作尚未開放」「這個動作需要的條件尚未開放。」「試標回合資料尚未開放。」與不帶數字的判定框句子；`ConditionList` 接資料。
  - #770：S28、S72、S335；`ap_` 參數登記；在標記進度選階段時寫 `ap_stage`。
  - #771：S25、S26、S50、S52、S69、S73、S333；`wl_` 參數登記。
  - #737：S18、S56 的資料集總筆數；`getTask` 以新增欄位補總筆數。

  驗證：六張 issue 的本文各有一段「從 #763 移交」，`gh issue view <N>` 看得到。[@ops]

- [ ] 8.2 規格實作進度（`AGENTS.md` §Spec delivery progress）：更新 `docs/specs/03-task-management/index.mdx` 規格一覽表 03-03 那一列的實作進度格：進入任務詳情、概覽、網址與畫面狀態同步、載入狀態與三種寬度共 61 列由本單驗收，D12 表中的列只驗本單那一半並寫出接手 issue，附本單 PR 與歸檔驗收連結。只改那一格，不動其他欄與表外內容；03-01、03-02、06-02、07-01、07-02、07-03 這幾張來源頁的移交結清記在 `acceptance.md` 與 PR 本文。驗證：`pnpm check:specs`。[@ops]
- [ ] 8.3 原型同步（`AGENTS.md` §Prototype sync；ud §原型同步備註、§待維護者確認）：在 #763 的 Epic 底下開 `[UI] 03-03 任務詳情: 原型照 #763 裁定更新`（已有就併入），逐項列出並標做或不做：做——「目前回合」沒有回合時 `-` 改 `—`（E2）、第一次載入的分頁列改成骨架（W5，待維護者確認核准畫面 2 的理解後）、找不到與無權限的標頭標題改「任務詳情」（W6）、「任務代碼」改「任務編號」與判定框「未達標」說明改「新增試標回合 R{next}」（W7）；不做並寫理由——沒有資料時的標頭、數字卡與色帶（W4，原型有示範資料）、未落地分頁的暫時說明（W1）、非草稿沒有回合資料時的字面（W3）、停用字色、「回任務列表」大小與字級（W8–W10，前端刻意沿用共用元件）。每項連到 clarification 的裁定。驗證：`gh issue view <N>` 看得到這些項目，且它掛在 #763 的 Epic 底下。[@ops]

## Workflow follow-up

以下是驗收、歸檔與合併的參考資訊，不屬於實作 task。

- 全部 task 完成且工作區乾淨後交由 code-reviewer 審查（跨模型，`codex exec`）；修正由實作角色另開 commit。再交由 acceptance-verifier 依 `openspec/config.yaml` 的 `operations.apply.guidance` 驗收。
- 驗收要點：
  - `acceptance.md` 的「規格頁驗收標準覆蓋」表列出 03-03 的 61 列，D12 表中的列標 partial 與接手 issue；移交進來的 ID 另列一段，`07-02-S64` 註明只驗三種小標籤、ledger 仍記在 #777。
  - 「畫面對照」表以 ud §版面與控制項對照 的每一列，在 1440、768、375 對照原型視圖；E1、E2 是已核可例外，W1–W10 是待維護者確認。
  - 已知影響：部署後仍開著的瀏覽器分頁的頁籤保存資料是第 1 版，頁籤列只剩目前這一頁一次（design 風險第 1 列）。
- PR 本文的「待維護者確認」列出 ud §待維護者確認 W1–W10、ud §文案 標「待維護者確認」的字面（含瀏覽器標題、未開放分頁的說明、推進操作尚未開放、條件位置、試標回合資料尚未開放、不帶數字的判定框句子、「任務編號」、「新增試標回合 R{next}」、三個無障礙名稱），以及 clarification Q1–Q16 由主 session 依概括授權決定、待維護者覆核。
- 驗收通過後由 ops 完成第 8 組，再執行 `/opsx:archive`，歸檔改動進同一張 PR，在合併之前完成。
