# Tasks

依據：行為看 `specs/`，做法看 [design.md](./design.md)（下稱 D）與 [system-design.md](./system-design.md)（下稱 sd），欄位看 [api-contract.md](./api-contract.md)，畫面看 [ui-design.md](./ui-design.md)（下稱 ui），裁定看 [clarification.md](./clarification.md)。

## 怎麼分工

| 線   | 群組             | 只改這些                                                                                                               | 什麼時候開始                                 |
| :--- | :--------------- | :--------------------------------------------------------------------------------------------------------------------- | :------------------------------------------- |
| 後端 | 2.1 到 2.3、3、4 | `backend/`、`docs/`（`frontend-routes.mdx` 除外）、`scripts/`、`critical-coverage.json`、`frontend/src/api/generated/` | 群組 1 之後，依序                            |
| 前端 | 2.4、5.1、5.2    | `frontend/src/`（`api/generated/` 除外）                                                                               | 群組 1 之後；2.4 先做                        |
|      | 6                | 關卡，不改功能                                                                                                         | 2 到 5 都完成之後                            |
| 前端 | 7.1 到 7.4       | `frontend/src/`（`api/generated/` 除外）、`critical-coverage.json` 的前端清單                                          | 3.3 與 5.1、5.2 完成之後；和 4.1 到 4.7 同時 |
| 前端 | 7.5、7.6、8、9   | `frontend/src/`、`e2e/`、`frontend-routes.mdx`、本 change 的 `style-map.json` 與 `ui-design.md` 的數值                 | 關卡 6.1 通過、7.1 到 7.4 完成之後，依序     |
|      | 10               | 不改功能，只檢查                                                                                                       | 全部完成後                                   |

#773 合併、1.1 與 1.2 核對完，兩條線就能同時開始。可以同時做的只有：2.4 和 2.1 到 2.3；5.1、5.2 和群組 3、4；7.1 到 7.4 和 4.1 到 4.7；7.2、7.3 與 7.4 彼此；8.2 到 8.5 彼此。3.1 要等 2.4。其餘依序。**7.1 到 7.4 不等關卡**，因為 3.3 之後契約與產生的型別已經定下來，用照契約做的替身就能驗；7.5 起要等，頁面到那裡才接上真的資料。兩條線在同一個 worktree：各自以路徑 `git add`，不同時提交。

共同約定：

- **路徑**：`TK/` 是 `backend/app/modules/task/`，`DS/` 是 `backend/app/modules/dataset/`，`BT/` 是 `backend/tests/`，`AW/` 是 `frontend/src/features/annotation/annotation-workspace/`，`PG/` 是 `frontend/src/pages/annotation-annotation-workspace/`，`C/` 是 `frontend/src/components/`。語言檔在 `frontend/src/lib/i18n/locales/{zh-TW,en}/`，字面照 ui §字面
- **TDD**：先寫失敗的測試，確認紅燈是因為行為還沒做，再實作。同一個 task 交付測試與實作
- **編號**：寫在測試標題的開頭（`[04-02-S<n>]`），一個編號只由一個 task 的一則測試主責，見最後的對照表。#773 已經標過、這次才驗到工作區那一半的編號，在主責的 task 裡把標記移過來，原來的測試留著、只拿掉編號。補充的測試只寫 Scenario 名稱
- **兩輪**：同一組後端測試跑 `cd backend && uv run pytest <檔案>` 與 `cd backend && TEST_DATABASE_URL=postgresql+asyncpg://... uv run pytest <檔案>`（本機 `docker run postgres:16`），PostgreSQL 那一輪 0 skipped
- **後端檢查**：`cd backend && uv run ruff check . && uv run ruff format --check . && uv run mypy --strict app tests/support && uv run lint-imports && uv run pytest -m lint -p no:xdist tests/lint && uv run pytest tests/unit/test_size_limits.py`
- **前端檢查**：`pnpm --filter frontend lint && pnpm --filter frontend typecheck && pnpm --filter frontend build`
- **跑指定的前端測試**：`cd frontend && pnpm exec vitest run <檔案>`。`pnpm --filter frontend test -- <檔案>` 會忽略檔名、跑完全部
- **E2E 用自己的埠**：`E2E_BASE_URL=http://localhost:5279 E2E_API_URL=http://localhost:8279 pnpm --filter e2e exec playwright test <檔案>`，先確認這兩個埠沒有人用；預設的埠會接到別的 worktree 開著的服務。寄信的替身固定在 4319，別的 worktree 正在跑 E2E 時等它結束
- **重新產生契約**：`pnpm api:sync`，再逐欄和 `api-contract.md` 核對。「零差異」只看產生的檔案：`git status --porcelain -- backend/openapi.json docs/diagrams/architecture/api.openapi.json frontend/src/api/generated` 沒有輸出，不看前端正在改的檔案
- **前端先提交**：兩條線在同一個資料夾，3.2、3.3、4.5 的 `pnpm api:sync` 與前端型別檢查會讀到 `frontend/src/` 還沒提交的檔案。後端跑之前，前端先提交到檢查通過的狀態並停手，跑完才繼續。4.7 量測時主機要閒置，前端同樣先提交、停手
- 本機只跑 task 列出的檔案，全部的測試由 PR 的 CI 證明（10.2）。每個群組完成、檢查通過才提交；提交後分支上沒有紅的測試
- 假資料要一眼看得出是假的，記號用 `CANARY-` 開頭。不在 worktree 建置文件站，文件只跑 `pnpm check:specs`

## 1. 認領時核對

- [x] 1.1 確認後端的底子沒有再變。規劃時已對過 #773 的程式（`948377021`，已併進本分支；差異與做法在 `clarification.md` §和 #773 的程式對過），這裡只看之後的改動：併入 `origin/main`，逐檔看 `git diff 948377021..origin/main -- backend scripts critical-coverage.json`。特別確認：`TK/repository/annotation_tasks.py` 的 `AnnotationTaskRepository.find(task_id, user_id, role)` 與 `AnnotationTaskRow.run_id(run_type)`、`TK/service/annotation_tasks.py` 的 `find_granted_task`、`TK/service/annotator_work.py` 的 `AnnotatorWorkReader.read(shares, now=)` 與 `AnnotatorWork.by_status`、`TK/repository/annotator_share.py`、`TK/service/item_texts.py` 的 `labels`、`DS/service/public_values.py`、`TK/service/annotation_items.py` 的 `_frozen_settings` 與兩個狀態對照、`TK/router/annotation_list.py` 的路徑與查詢型別、`BT/support/leak_calls.py`、`leak_scene.py`、`BT/lint/test_annotation_list_readers.py` 的 `READERS`、`BT/integration/task/test_annotation_list_isolation.py` 的 `World`、`scripts/measure-annotation-reads.mjs` 的 `CASES` 與 `STATES`。已經由 #773 搬到共用處的，本單對應的「搬」就不做。**規格**：04-01、04-02、07-02 對 `specs/` 的 52 列（2026-12-23 以 #1340 合併後的 `main` 比過，沒有一列變）。**#1200**：`config_payload.field_order[]` 寫進去沒有、`StoredSettings.field_roles` 照它排了沒有；沒有就照 D8。把「相同／不同／沒有」寫進 issue #1279，有不同就停下回報。驗證：核對表在 #1279；`pnpm check:specs`、`pnpm check:er`、`pnpm exec openspec validate annotation-workspace-open --strict` 通過，而且沒有「Archive would refuse」 [@backend-developer]
- [x] 1.2 確認前端的底子沒有再變並重量原型。同樣只看 `git diff 948377021..origin/main -- frontend e2e design`，特別確認：`frontend/src/lib/annotation-address.ts`（`readTaskAddress`、`workspaceHref`、`listHrefFromWorkspace`、`ANNOTATION_WORKSPACE_PATH`、`setOrDelete` 會把同名的參數併成一個）、`features/annotation/index.ts`、`features/annotation/annotation-list/` 的 `guarded-read.ts`、`use-annotation-list.ts` 的 `failureOf`、`annotation-list-cache.ts`，`frontend/src/lib/list-focus.ts`（要求焦點時寫明動作會到哪個網址，留在原地的寫 `stay`；換到別的網址就作廢），`frontend/src/app/use-sidebar-nav.ts`（已經會從工作區的網址組回清單）、`router.tsx` 的 `annotationListRoute`、`app-shell-layout.test.tsx` 的 `UNBUILT_PAGE`，語言檔 `annotationList`、`common`，`e2e/shared/annotation-list-page.ts` 與 `trial-rounds.ts` 的 `submitWork`。頁籤的寫法照 `frontend/src/pages/dev-tab-fixtures/` 的 `fixture-routes.tsx`、`fixture-item-workspace.tsx`，行為照主規格 `workspace-tabs`。接著照 ui §實作前先做 跑 `node scripts/compare-prototype-impl.mjs openspec/changes/annotation-workspace-open/style-map.json --prototype-only`；量到不同時才校正 `ui-design.md` 與 `style-map.json`。驗證：結束碼 0，輸出與核對結果補進同一則核對表 [@frontend-developer]

## 2. 題目與摘要的規則（2.4 可和 2.1 到 2.3 平行）

- [x] 2.1 數字照檔案的寫法：#773 已在 `DS/service/public_values.py` 以 `NumberText` 做好，本單不改程式，只把缺的案例補進 `BT/integration/dataset/test_public_values.py`：`1e400` 與 `-0`（用 `BT/support/public_items.py` 的 `store_public_text`，匯入收不下這種數）。`1.10`、5,000 位的整數、巢狀的數字與 `U+0000` #773 已經有了，不重寫。補的案例有一個是紅的，才改 `public_values`，並回報。驗證：該檔與 `BT/integration/dataset/test_public_columns.py`、`BT/integration/task/test_annotation_items.py` 兩輪、「後端檢查」通過（D6） [@backend-developer]
- [x] 2.2 摘要。`TK/item_summary.py`（#773 建立，現在只有 `sample_label`）加 `summarise`，回 `ItemSummary`（文字、則數、人數），有 `allow_id`；再加常數 `SUMMARY_MAX_LENGTH` 1,000。**「選欄位、取文字」一開始就是自己的純函式**，和語言無關、不截斷，由 `summarise` 呼叫，也有自己的測試案例；#1338 要存的就是這一段文字，不得留到那時再拆（D13）。照 #1258 登記的簽章建規格 04-01 第 26 到 29、34 條，並在它的 issue 留言讓它沿用。先在 `BT/unit/task/test_item_summary.py` 寫失敗的案例：spec annotation-workspace-access「摘要的語言」，`allow_id=False` 時 S377 的四種、則數與人數、發言者全空、不讀用途是輸出的欄位，以及「對話串只顯示指到的子欄位」的左欄那一半：和 2.3 共用一個挑子欄位的純函式，放在 `TK/item_fields.py`，由這個 task 先建；「對話串的欄位整欄就是文字」的摘要那一半也在這裡。這個函式不分作用角色。數字用 `NumberText`，摘要與編號顯示同樣的字。驗證：該檔（#773 的編號案例不改斷言）與「後端檢查」通過（等 2.1） [@backend-developer]
- [x] 2.3 題目的欄位。完成 `TK/item_fields.py`（`content_columns`、`item_field`；以堆疊寫 JSON，不用遞迴；縮排的合計上限是具名常數 2,097,152 位元組，D12）；`TK/task_settings_rules.py` 的 `StoredSettings.field_roles` 依 `field_order[]` 排，沒有就照物件的順序，#1200 已經做了就不改。先寫失敗的 `BT/unit/task/test_item_fields.py`：只列輸入與背景參考、「沒有值的欄位」三種、「對話串只顯示指到的子欄位」的每一種形狀、「對話串的欄位整欄就是文字」、沒有設定對話串時照原樣、縮排兩格與非 ASCII、「很大的內容不縮排但完整」（剛好、多 1 個位元組、兩欄各自不到而合計超過、對調順序）、1 MB 的 5,000 與 9,000 層直接呼叫函式、單獨的代理字元、1 MB 的字串、虛構的輸出類型不影響結果；`BT/unit/task/test_task_settings_rules.py` 或既有的同名測試加 `"2"`、`"1"` 的順序與沒有順序兩種。驗證：以上測試與「後端檢查」通過（等 2.2） [@backend-developer]
- [x] 2.4 前端的快取規則先建：`AW/annotation-workspace-cache.ts`，三個讀取的鍵（外框的鍵不含那一筆）、關頁籤釋放、失去角色時全部清掉、題目只留目前、前一筆與先讀的一筆。`features/annotation/annotation-list/guarded-read.ts` 搬到 `features/annotation/guarded-read.ts`，`use-annotation-list.ts` 的 `failureOf` 搬到 `features/annotation/read-failure.ts`，清單改匯入，行為不變。先寫失敗的 `AW/annotation-workspace-cache.test.ts`，用真的 `QueryClient` 走到每一個分支。還沒有接進頁面。驗證：`cd frontend && pnpm exec vitest run src/features/annotation/annotation-workspace` 與「前端檢查」（D7） [@frontend-developer]

## 3. 後端：覆蓋率清單、契約與三個讀取

- [x] 3.1 覆蓋率的第三項與漏列檢查：`critical-coverage.json` 加 `answer-isolation`，後端列 sd §答案隔離的覆蓋率門檻 裡現在存在的檔案（含 `TK/item_fields.py`），前端列 `AW/annotation-workspace-cache.ts`；`scripts/check-critical-coverage.mjs` 的 `ITEMS` 與檔頭；`scripts/ci-changed-paths.mjs` 讓 `critical-coverage.json` 算進後端測試的輸入。先寫失敗的 `scripts/tests/check-critical-coverage.test.mjs`（「答案隔離低於門檻時 CI 失敗」「三項都達標時通過」「清單只有三項」）、`scripts/tests/ci-changed-paths.test.mjs`，與 `BT/lint/test_answer_isolation_paths.py`（「漏列讀內容的檔案時失敗」，附反例）。一起改 `docs/development/rules/testing-agent-rules.mdx` T10、`security-agent-rules.mdx` S5 的檢查方式。驗證：`node --test scripts/tests/check-critical-coverage.test.mjs scripts/tests/ci-changed-paths.test.mjs`、「後端檢查」、`pnpm check:specs`；90% 由 6.1 的 CI `coverage` job 證明，不到就在這個 task 補測試（等 2.3、2.4；D7） [@backend-developer]
- [x] 3.2 三個端點的契約與授權：`TK/schemas/annotation_workspace.py`、`TK/router/annotation_workspace.py`、`TK/router/common.py` 的 `WORKSPACE_GRANT`、`TK/service/annotation_workspace.py`、`TK/repository/annotation_workspace.py`，方法先丟 `NotImplementedError`。查詢的 `RunTypeQuery`、`Limit`、`Offset` 由 `TK/router/annotation_list.py` 移到 `TK/router/common.py`，兩個 router 共用；路徑的作用角色本單只有 `annotator`，自己宣告。先寫失敗的 `BT/integration/task/test_annotation_workspace_authz.py`：「其他作用角色」「沒有登入與權限關掉」「看不到任務的回應相同」與 `422` 的形狀；`BT/unit/task/test_annotation_workspace_schemas.py` 鎖住三個回應的欄位名稱與可不可以是空值。**同一次**把三個 `operationId` 登記進 `BT/support/leak_calls.py` 的 `CALLS`；`Target` 加一個欄位放呼叫的人自己的一筆（沒有就任何一筆），由 `BT/support/leak_scene.py` 的 `target_of` 填，`Target.path` 給 `datasetItemId`；`BT/support/leak_scan.py` 的 `MAY_SELECT` 不加；把兩個新的後端檔加進 `critical-coverage.json`；**掃描之前先跑 `pnpm api:sync`**，因為它拿 `CALLS` 和 `openapi.json` 比，產生的契約與前端型別和這個 task 一起提交。驗證：以上兩輪；`BT/integration/test_dataset_leak_scan.py` 兩輪；`cd backend && uv run pytest tests/unit/test_openapi.py tests/unit/test_openapi_components.py tests/unit/test_openapi_tags.py`；「後端檢查」（等 3.1） [@backend-developer]
- [x] 3.3 重新產生 `openapi.json` 與前端型別並確認與 `api-contract.md` 一致：3.2 已經產生過，這裡只檢查，逐欄核對。驗證：契約零差異；`BT/integration/test_exported_document.py` 兩輪、`pnpm --filter frontend typecheck`、「後端檢查」通過；完成後 7.1 就能開始（等 3.2） [@backend-developer]

## 4. 後端：讀資料、隔離與量測

- [x] 4.1 外框：`TK/repository/annotator_share.py` 的 `position_of`、`first_item`，把 `TK/service/annotation_items.py` 的 `_frozen_settings` 移到 `TK/service/annotation_tasks.py` 並改名 `frozen_settings`，兩個狀態的對照（`saved` 對資料庫的 `draft`）一起移過去公開，行為不變；已提交的筆數取自 `AnnotatorWork.by_status`，`TK/repository/annotation_workspace.py` 的 `annotator_guideline`，`AnnotationWorkspaceService.open`。先寫失敗的 `BT/integration/task/test_annotation_workspace_frame.py`：「外框拿得到的」「外框裡完全沒有的」「帶來的那一筆不能用」「一筆都沒有」「標記員只看得到標記員那一組說明」「說明另存新版」、已完成的任務仍讀得到試標。驗證：以上與 `BT/integration/task/test_annotation_items.py` 兩輪、「後端檢查」通過（等 3.3） [@backend-developer]
- [x] 4.2 左欄：`TK/service/item_texts.py` 的 `queue_summaries`、`AnnotationWorkspaceService.items`。先寫失敗的 `BT/integration/task/test_annotation_workspace_items.py`：`[04-02-S70]`、「左欄一列拿得到的」「左欄裡完全沒有的」「摘要的長度」「形狀不對與超過最後一頁」、兩位標記員各算各的，`itemCount`、`total` 與 `getAnnotationTask.itemCount` 相等。驗證：兩輪與「後端檢查」通過（等 4.1） [@backend-developer]
- [x] 4.3 一筆題目：`TK/repository/annotator_share.py` 的 `holds`、`TK/service/item_texts.py` 的 `content`、`AnnotationWorkspaceService.item`。先寫失敗的 `BT/integration/task/test_annotation_workspace_item.py`：「題目拿得到的」「題目裡完全沒有的」（含 SQL 參數）「沒有值的欄位」「文字與數字照檔案的寫法」「欄位的順序」「不是自己的那一筆」「對話串只顯示指到的子欄位」（三個回應與紀錄檔）「對話串的欄位整欄就是文字」「層數很多的內容讀得到」的 100 層（經真的匯入與路由，斷言回應不超過 5 MiB）；`[04-02-S377]` 四種都比對外框、左欄與題目三個回應。驗證：群組 3、4 的測試檔兩輪通過；`grep -rn NotImplementedError backend/app/modules/task` 沒有本單留下的（等 4.2） [@backend-developer]
- [x] 4.4 隔離、一致與靜態檢查。先把 `BT/integration/task/test_annotation_list_isolation.py` 的 `World`、`_world`、`_records`、`_annotate`、`_by_split` 搬到 `BT/support/annotation_world.py`，清單的測試改匯入、斷言不改。先寫失敗的 `BT/integration/task/test_annotation_workspace_isolation.py`：`[04-02-S313]` 的 (1) 與 (4)，含「有沒有測試集的兩個任務讀起來逐字相同」（用 `annotation_world.py`，它在定版前固定識別碼、發布時固定種子；每一筆、每一頁、兩種語言，加 `404` 與 `422`；**比對前不得排序**）、「同一個任務裡只差受保護內容的兩筆」「比對真的抓得到差異」（常駐的反例，不改產品的查詢）、`[05-03-S22]`、`[06-02-S46]`；`BT/integration/task/test_annotation_workspace_snapshot.py`：「讀到一半有人動作」六種、「開著的時候變了」「讀取不留紀錄」「讀取的句數固定」；#773 的 `BT/lint/test_annotation_list_readers.py` 在 `READERS` 加本單的後端檔案（進 `dataset` 仍只有 `service/item_texts.py`）與「工作區的三種越界都被擋下」；`BT/integration/test_dataset_leak_scan.py`：「全部端點的掃描涵蓋這三個」。驗證：兩輪與「後端檢查」通過（等 4.3；D5） [@backend-developer]
- [x] 4.5 依實作校正 `docs/diagrams/architecture/` 的 `backend-modules.mdx`、`error-codes.mdx`、`endpoint-authorization.mdx`，拿掉本單的「規劃中」。重新產生 `openapi.json` 與前端型別並確認與 `api-contract.md` 一致。驗證：`pnpm check:specs`；`pnpm api:sync` 後 `git status --porcelain -- backend/openapi.json docs/diagrams/architecture/api.openapi.json frontend/src/api/generated` 沒有輸出；「後端檢查」（等 4.4） [@backend-developer]
- [x] 4.6 依實作校正 `docs/diagrams/architecture/data-table-dictionary.mdx` 的 `field_order[]`：寫入屬 #1200，讀的地方是標記工作區；#1200 還沒合併時維持「規劃中」。沒有表、欄或索引異動。驗證：`pnpm check:er && pnpm check:specs`（等 4.3） [@dba]
- [x] 4.7 量測：在 #773 建立的 `scripts/measure-annotation-reads.mjs` 與 `BT/support/annotation_volume.py` 加三個端點。現有的案例都是同一個人拿滿 200,000 筆，左欄與換筆要另加一個案例：`add_large_run` 多收「受測的人拿幾筆」。`judge` 現在一定比 `total`，讀一筆題目與外框改比各自的筆數或不比。資料分兩步寫：`add_large_run(records=False)` 是剛發布，再由 `add_large_records` 寫作業，依清單位置十筆裡四筆送出、一筆草稿；PostgreSQL 照 `STATES` 兩種都量（`new`、`worked`），SQLite 只量 `worked`，新案例的期望筆數要分兩種寫。先在 `scripts/tests/measure-annotation-reads.test.mjs` 寫失敗的判斷。後端容器限 1 GB、2 顆 CPU，兩種資料庫。自己那一份 2,000 筆，名額 200,000 與 600,000 個，左欄量第一頁與最後一頁；另量上限 1 MB 的文字、1 MB 而 100 層的內容、縮排文字剛好 2,097,152 位元組的內容、一頁 50 筆都是 1 MB 的左欄，並記回應大小。驗證：`node --test scripts/tests/measure-annotation-reads.test.mjs`；主機閒置時「各種大小都在上限內」結束碼都是 0，數字貼進 PR，留給 `acceptance.md`。**任何一次超過 PostgreSQL 5 秒或 SQLite 10 秒，停下回報，不進關卡**（等 4.4；D9） [@backend-developer]
  - 量測結果（2026-12-23，`259ae80bb`，兩種資料庫結束碼都是 0；量的時候主機負載 SQLite 4.6 到 11.3、PostgreSQL 3.3 到 7.0，不是完全閒置）。每格是最慢的一次，秒：

    | 讀什麼                                                     | SQLite（上限 10） | PostgreSQL（上限 5） |
    | :--------------------------------------------------------- | ----------------: | -------------------: |
    | 外框，自己 2,000 筆，200,000 與 600,000 個名額             |              1.36 |                 0.50 |
    | 左欄第一頁與最後一頁，同上                                 |              1.20 |                 0.42 |
    | 一筆普通的題目                                             |              0.02 |                 0.02 |
    | 1 MB 文字、1 MB 而 100 層、縮排剛好 2,097,152 位元組的題目 |              0.98 |                 0.77 |
    | 一頁 50 筆，每筆 1 MB 文字                                 |              0.14 |                 0.14 |
    | 一頁 50 筆，每筆 1 MB 的數字清單                           |              2.07 |                 2.12 |
    | 標記清單原有的三種案例                                     |              3.49 |                 2.82 |

    一筆題目的回應最大 2,516,851 位元組。數字清單那一列第一次量時後端記憶體用盡（`502`），改成一筆一筆解碼後是 13.76 與 13.15 秒，再改成只有摘要要顯示的數字才照檔案的寫法讀，才到現在的數字。

## 5. 前端：不讀資料的共用部分（可平行，和 3、4 同時）

- [x] 5.1 搬題目的元件：`features/task-management/task-new/label-config/preview/` 的 `preview-content.tsx`（文字與空的兩種）、`evidence-block.tsx`、`segment-block.tsx` 搬到 `C/sample-content/` 的 `sample-content.tsx`、`evidence-block.tsx`、`segment-block.tsx`，連同使用者一次改完，刪掉舊的；新的元件不讀語言檔，加「原始內容」與「有沒有自己的框」。先寫失敗的同名測試，含「內容只當文字」「不是文字與沒有內容的欄位」；標記預覽的測試只改匯入。驗證：`cd frontend && pnpm exec vitest run src/components/sample-content src/features/task-management/task-new`；`task-management/` 裡有標記預覽的 E2E 以自己的埠通過；「前端檢查」（D10） [@frontend-developer]
- [x] 5.2 網址：`frontend/src/lib/annotation-address.ts` 加 `replaceSample(search, datasetItemId)`：在原本的查詢字串上只換 `sample_id`，不經過會重建參數的 `contextParams`。先在 `annotation-address.test.ts` 寫失敗的 `[04-02-S20]`、`[04-02-S21]`、`[04-02-S22]`、`[04-02-S24]`、`[04-02-S28]`（同名的參數與順序都不變），以及換回清單不帶那一筆與 `notice`。驗證：`cd frontend && pnpm exec vitest run src/lib/annotation-address.test.ts` 與「前端檢查」 [@frontend-developer]

## 6. 關卡：第一次審查

- [x] 6.1 群組 2 到 5 都完成之後做；那時已經提交的 7.1 到 7.4 一起留在分支上，CI 也要綠。併入最新的 `origin/main`，跑「後端檢查」「前端檢查」、`pnpm api:sync` 零差異、`pnpm test:scripts`、`pnpm check:specs`、`pnpm check:er`，推上草稿 PR，CI 全部 `success`，`coverage` job 印出三項前後端都不低於 90%；再由主 session 以 `codex exec` 審查群組 1 到 5 的差異，特別看標記員拿得到什麼、相同的 `404`、數字與順序、覆蓋率清單有沒有漏。Critical 與 High 由寫那段程式的角色修好、重審；改到契約時，由前端跟著修 7.1 到 7.4。7.1 到 7.4 的差異留到 9.2 審。驗證：PR 上有審查留言，沒有未解決的 Critical 或 High；**通過之前不開始 7.5**（D11） [@backend-developer]
  - 證據：後端 `codex exec` 三輪，第三輪的兩條 High 已在 `f16e0c7bc` 補上，沒有再審一輪；[CI 51336815758](https://github.com/label-suite/label-suite/actions/runs/51336815758)（`f668183b4`）每個 job 都是 `success`，覆蓋率三項前後端都高於 90%

## 7. 前端：標記工作區的頁面（7.1 到 7.4 可和 4.1 到 4.7 平行）

7.1 到 7.4 的單元測試用替身：形狀照 `api-contract.md`，型別取自產生的 client，回應以 MSW 給。

- [x] 7.1 讀取與字：`AW/use-annotation-workspace.ts` 把三個讀取折成畫面狀態，新增語言檔 `annotationWorkspace` 全部的鍵，和清單相同的字由 `annotationList` 移到 `common`，清單改讀那一份、字不變：`notFound.*`、`breadcrumb.annotator`、`breadcrumb.reviewer`、`breadcrumb.label`、`breadcrumb.current`、`loading`、`loadError.retry`、完成狀態的「已送出」「已儲存」（清單的「待處理」與工作區的「待標記」不同，各留各的）；讀取一律經 `guardedRead`，錯誤照 `failureOf` 分；`annotationList.json` 的 `summary` 補英文單數（試標只有一筆時是 `This round: 1 item`），`work-summary.ts` 照正式標記的 `officialOne` 做，先在 `task-info-card.test.tsx` 寫失敗的案例；把 hook 加進 `critical-coverage.json` 的前端清單。先寫失敗的 `AW/use-annotation-workspace.test.tsx`：「讀取中看不到舊的題目」「連續換筆只顯示最後一筆」「先讀好的題目仍要再確認」「目前那一筆改派給別人」「後面的一筆改派之後仍走得過去」（一路按到原本的第 5 筆，左欄恰 9 列）「很長的清單在重讀途中換筆」（200 筆，真的分頁）「自動重讀有上限」（數請求的次數）「外框還沒回來就換筆」「連按三次之後才發現失去角色」「先讀的那一筆不能讀」「作業中途換語言」「換過語言之後失去角色」（兩種語言的快取都清掉）、失去角色後快取裡什麼都沒有；照 `api-contract.md` 的狀態表逐列驗；spec frontend-i18n 新加的 Scenario。驗證：`cd frontend && pnpm exec vitest run src/features/annotation src/lib/i18n` 與「前端檢查」；`node --test scripts/tests/check-critical-coverage.test.mjs`（D3；等 2.4、3.3、5.2，不等 6.1） [@frontend-developer]
- [x] 7.2 左欄：`AW/sample-column.tsx`、`sample-row.tsx`、`sample-column-skeleton.tsx`、`dimensions.ts`。先寫失敗的同名測試：`[04-02-S07]`、`[04-02-S09]`、「對話串的摘要標籤」「很長的清單可以用鍵盤」、摘要是空值時顯示位置、往上補一頁時畫面不跳、失敗與重試。驗證：`cd frontend && pnpm exec vitest run src/features/annotation/annotation-workspace` 與「前端檢查」（等 7.1，不等 6.1；可和 7.3、7.4 同時） [@frontend-developer]
- [x] 7.3 換筆那一列與快捷鍵：`AW/sample-navigation.tsx`、`AW/use-sample-shortcuts.ts`。先寫失敗的同名測試：`[04-02-S13]`、`[04-02-S29]`（含儲存與送出兩組只攔下、不動作）、`[04-02-S30]`、「只有一筆」「桌面很窄時的長進度」的排法、按住只算一次、對話框開著時只攔下、停用時焦點還在、進度條的名稱。驗證：同 7.2（等 7.1，不等 6.1；可和 7.2、7.4 同時） [@frontend-developer]
- [x] 7.4 題目與說明：`AW/question-card.tsx`、`question-skeleton.tsx`、`task-guide.tsx`、`guideline-column.tsx`、`guideline-drawer.tsx`。先寫失敗的同名測試：`[04-02-S05]`、`[04-02-S44]`、`[04-02-S46]`、「題目的順序與全文」「還不能作答的說明」「沒有操作指引」、收合的抽屜 Tab 走不進去。驗證：同 7.2（等 7.1，不等 6.1；可和 7.2、7.3 同時） [@frontend-developer]
- [x] 7.5 頁面接起來：`AW/annotation-workspace-view.tsx`、`workspace-breadcrumb.tsx`、`workspace-load-error.tsx`，`PG/annotation-workspace-page.tsx`、`PG/use-workspace-tab-marks.ts`、`PG/index.ts`，`frontend/src/features/annotation/index.ts`、`frontend/src/app/router.tsx`（頁籤宣告、快捷鍵組）、`frontend/src/app/workspace-tabs/use-tab-cache-release.ts`；`frontend/src/app/app-shell-layout.test.tsx` 的 `UNBUILT_PAGE` 現在就是工作區的路徑，換成還沒有頁面的 `/dataset/dataset-analysis-list`。先寫失敗的 `frontend/src/app/annotation-workspace-page.test.tsx`：`[04-02-S06]`、`[04-02-S34]`、`[04-02-S35]`、`[04-02-S36]`、`[04-02-S45]`、「審核員回到自己的清單」「平台關掉標記員那一格」「一塊失敗不影響其他塊」「重試成功」「權限恢復不自己換回去」「開著時退回草稿」、換筆的朗讀與焦點；spec frontend-routing「標記工作區的瀏覽器標題」。「重試」的焦點用 `frontend/src/lib/list-focus.ts` 的 `useRequestListFocus`、`useRestoreListFocus`，自己的鍵、`stay: true`；清單的 `use-retry-focus.ts` 綁在清單的鍵上，不搬。「正式建置含標記清單」（#773 少的那一則）與「正式建置含標記工作區」放 `frontend/src/app/router.test.tsx`，照同檔既有的「正式建置含任務詳情」：以正式建置的路由表打開網址，看得到左欄。這是路由層的證據，不是瀏覽真的建置輸出；`pnpm --filter frontend build` 只另外證明建得起來。驗證：`cd frontend && pnpm exec vitest run src/app/annotation-workspace-page.test.tsx src/app/app-shell-layout.test.tsx src/app/app-root.tabs.test.tsx src/app/router.test.tsx src/features/annotation` 與「前端檢查」（等 6.1、7.2、7.3、7.4；D4） [@frontend-developer]
- [x] 7.6 側欄與快捷鍵總覽：頁面回報目前任務的作用角色，離開、找不到與無權限時清掉；側欄從工作區組回清單的連結 #773 已經做好（`frontend/src/app/use-sidebar-nav.ts`），本單只把它自己寫的一份路徑換成 `annotation-address.ts` 匯出的 `ANNOTATION_WORKSPACE_PATH`。先寫失敗的 `frontend/src/app/app-shell-layout.sidebar-roles.test.tsx`：spec task-role-summary「標記工作區取網址上的作用角色」、在工作區的「標記作業」連結；`[07-01-S50]` 放 `frontend/src/app/annotation-workspace-page.shortcuts.test.tsx`。驗證：`cd frontend && pnpm exec vitest run src/app/app-shell-layout.sidebar-roles.test.tsx src/app/annotation-workspace-page.shortcuts.test.tsx src/features/app-shell` 與「前端檢查」（等 7.5） [@frontend-developer]

## 8. E2E（8.2 到 8.5 可平行）

- [x] 8.1 準備資料：新增 `e2e/shared/annotation-workspace-page.ts`；`e2e/shared/task_db.py` 沿用 `finish-round`、`add-dataset`、`set-member`（移除角色）；建立並發布任務、另一個人登入、讀清單與卡片用 `e2e/shared/annotation-list-page.ts` 的 `publishedTask`、`signedInPerson`、`readItems`、`readTaskCard`，已送出與草稿用 `trial-rounds.ts` 的 `submitWork(taskId, count, { member, status, at, mark })`，帶記號的資料集用 `publishedTask` 的 `marked` 與 `tasks.ts` 的 `DATASET_MARKS`；只加現在沒有的「改派一筆」與「排除一筆」（既有的 `exclude-work` 一次排除全部還沒提交的），防護不變。本單不讀作答。驗證：每個動作各做一次並以 `getAnnotationWorkspace` 讀回；`pnpm --filter e2e test:static` [@frontend-developer]
- [x] 8.2 新增 `e2e/annotation/annotation-workspace-open.spec.ts`：`[04-02-S01]`、`[04-02-S02]`、`[04-02-S03]`、`[04-02-S04]`、`[04-02-S08]`、`[04-02-S11]`、`[04-02-S16]`、`[04-02-S374]`、`[04-02-S375]`；以 `marked` 的資料集驗：`DATASET_MARKS` 的 `protected` 與 `answer` 不在畫面、網址與瀏覽器儲存，`public` 看得到（證明記號真的在資料裡）。驗證：以自己的埠、`--repeat-each=3` 通過（等 8.1） [@frontend-developer]
- [x] 8.3 新增 `e2e/annotation/annotation-workspace-move.spec.ts`：`[04-02-S23]`、`[04-02-S27]`、`[04-02-S43]`、`[04-02-S376]`；真的按 `Alt` 加方向鍵時瀏覽器沒有回上一頁。驗證：同 8.2（等 8.1） [@frontend-developer]
- [x] 8.4 新增 `e2e/annotation/annotation-workspace-return.spec.ts`：`[04-01-S04]`、`[04-01-S18]`、`[04-01-S22]`（標記的頁籤先開著、停在另一筆）、`[04-01-S23]`、`[04-01-S24]`、`[04-01-S37]`、`[04-01-S38]`、`[04-01-S39]`、`[04-01-S51]`、`[04-01-S52]`、`[04-01-S213]`；把這 11 個編號從 #773 的測試移過來，斷言不改：S04、S51 在 `e2e/annotation/annotation-list.spec.ts`，S23 在 `frontend/src/app/annotation-list-page.test.tsx`，S18、S22、S24、S52 在 `frontend/src/lib/annotation-address.test.ts`，S37、S38、S39、S213 在 `backend/tests/integration/task/test_annotator_work.py` 的說明文字。順手把 04-01-S31（`frontend/src/app/annotation-list-page.list.test.tsx`，現在寫在 S30 那一則的標題中間）與 04-01-S49（`e2e/annotation/annotation-list-access.spec.ts`，寫在 S16 那一則）各自拆成一則，編號放最前面。驗證：該測試檔通過；同 8.2；`pnpm check:scenarios --page 04-01` 沒有新的問題（等 8.1） [@frontend-developer]
- [x] 8.5 新增 `e2e/annotation/annotation-workspace-tabs.spec.ts`：`[07-02-S36]`、`[07-02-S64]`、`[07-02-S86]`（兩種）、`[07-01-S104]` 的 (2)、「真的清單與工作區只有一個頁籤」「在這個頁籤上重新整理算剛進來」「導回之後沒有打不開的頁籤」。`[07-01-S104]` 從 #773 的 `e2e/app-shell/sidebar-task-roles.spec.ts` 移過來，那裡的 (1)、(3)、(5) 斷言不改；(2) 的網址同樣帶第 2 頁（清單要超過一頁）。驗證：同 8.2；`pnpm --filter e2e exec playwright test app-shell/` 以自己的埠通過（等 8.1） [@frontend-developer]
- [x] 8.6 新增 `e2e/annotation/annotation-workspace-layout.spec.ts`：「桌面較窄時題目仍然看得到」；「桌面很窄時的長進度」；375、768、1024、1440 整頁不左右滑，抽屜打開時按得到「下一筆」，很長的題目捲到最後仍按得到換筆的按鈕。驗證：同 8.2（等 8.2 到 8.5） [@frontend-developer]

## 9. 原型對照與第二次審查

- [x] 9.1 校正 `style-map.json` 的前端 selector，啟動自己的前後端，跑 `node scripts/compare-prototype-impl.mjs openspec/changes/annotation-workspace-open/style-map.json --frontend <網址>`，沒有登記外的差異；量不到的照 ui §版面與控制項對照 逐條看，淺色與深色、中文與英文各一次。依實作校正 `docs/diagrams/architecture/frontend-routes.mdx`，拿掉本單的「規劃」與 §已知限制 裡「標記工作區」那一列。驗證：比對的結束碼 0，回報輸出；`pnpm check:specs` [@frontend-developer]
- [x] 9.2 **第二次審查。** 本機檢查與 CI 同 6.1；主 session 以 `codex exec` 審查群組 7 到 9 的差異，特別看換筆時的先後、失去角色時殘留什麼、導回與頁籤、鍵盤焦點。驗證：PR 上有審查留言，沒有未解決的 Critical 或 High（D11） [@frontend-developer]
  - 證據：前端 `codex exec` 四輪，最後一輪「No blocking findings」；[CI 51336815758](https://github.com/label-suite/label-suite/actions/runs/51336815758)（`f668183b4`）全部 `success`

## 10. 整體檢查

- [x] 10.1 併入最新的 `origin/main`，照 D §和其他單的重疊 逐列對齊；#1200 或 #774 在這段期間合併時只留 `main` 的那一份，重跑群組 2 到 4 的測試，它們新的檔案也在「答案隔離」裡。本機執行並回報摘要：「後端檢查」、`pnpm api:sync` 零差異、「前端檢查」、`pnpm --filter e2e test:static`、`pnpm test:scripts`、`pnpm check:specs`、`pnpm check:er`、`pnpm check:scenarios --page 04-01,04-02,05-03,06-02,07-01,07-02`、`pnpm exec openspec validate annotation-workspace-open --strict`；`git diff --name-only origin/main...HEAD` 沒有 `docs/specs/`、`design/prototype/`、`design/system/tokens/` [@backend-developer]
  - 證據：`4b9cddf7d` 併入含 #1200 歸檔的 `origin/main`；`docs/specs/` 只多了規格 04-02 §資料欄位 註記的候選表清單（多列一張 `task_guideline_confirmation`），沒有改需求
- [ ] 10.2 推上 PR 後，以 CI 證明本機沒有跑的全部測試並回報每個 job 的連結：`backend-sqlite`、`backend-postgres`（0 skipped）、`backend-redis`、`coverage`、`frontend` 與 E2E 的各段、`api-contract`、`compose`、`scenario-coverage`。驗證：全部 `success`；有偶發失敗要查出原因，不靠重跑過關 [@backend-developer]
  - 由主 session 在合併前確認，連結在 PR 1378

## 52 條的主責測試

沒有寫規格編號的是 04-02；＊是只驗一部分的 9 條。

| 在哪裡驗         | task | 編號                                                              | 條數 |
| :--------------- | :--- | :---------------------------------------------------------------- | ---: |
| 後端 integration | 4.2  | S70                                                               |    1 |
| 後端 integration | 4.3  | S377                                                              |    1 |
| 後端 integration | 4.4  | S313＊、05-03-S22＊、06-02-S46                                    |    3 |
| 前端 unit        | 5.2  | S20、S21、S22、S24、S28                                           |    5 |
| 前端             | 7.2  | S07、S09                                                          |    2 |
| 前端             | 7.3  | S13、S29＊、S30                                                   |    3 |
| 前端             | 7.4  | S05＊、S44、S46                                                   |    3 |
| 前端             | 7.5  | S06、S34、S35、S36、S45＊                                         |    5 |
| 前端             | 7.6  | 07-01-S50                                                         |    1 |
| E2E              | 8.2  | S01＊、S02、S03、S04、S08、S11、S16、S374、S375                   |    9 |
| E2E              | 8.3  | S23、S27、S43、S376                                               |    4 |
| E2E              | 8.4  | 04-01 的 S04、S18、S22＊、S23、S24、S37、S38、S39、S51、S52、S213 |   11 |
| E2E              | 8.5  | 07-01-S104＊、07-02 的 S36、S64＊、S86                            |    4 |

剩下的一半由誰驗：S01 → #778；S05、S29、05-03-S22 → #1317；04-01-S22 → #775；S45、07-01-S104 → #1228；07-02-S64 → #782。04-02-S378 本單只驗文字，不標編號，由 #1280 結清。

## Workflow follow-up

- `acceptance-verifier` 覆蓋 52 條：43 條完整、9 條「部分驗證」（S313 的審核員 → #1228、處置例外的專案負責人 → #781），另記 04-02-S378 的文字那一半。量測的數字與 `coverage` 三項的實測值貼進 `acceptance.md`；寫明哪些列用準備的資料。
- `ops` 更新 `scenario-ledger.json`：43 條結清；部分的 9 條指向上面的接手單。
- `ops` 在接手的 issue 加移交清單：
  - #1280：檔案接在 `TaskGuide` 下方，右欄與抽屜共用；結清 04-02-S378；進場先讀說明的時機在外框讀到之後
  - #778：S01 的作答；**換掉「目前只能閱讀題目，還不能作答。」**；判斷設定缺少的必要內容；換上配對的版面；新的欄位逐項加進回應、名單與隔離測試，`fields[]` 的四項不改意思
  - #1318：對話串一則一則的版面，搬 `DialogueThread`；沒有設定對話串的陣列改成可摺疊，標題「原始 JSON（尚未設定對話串欄位）」
  - #1317：S05、S29、05-03-S22；操作列與兩個快捷鍵；有沒存的作答時換筆與從清單點另一筆；`reportsUnsaved` 改成 `true`；送出後重讀進度與那一列；圈選的文字用同一個轉換函式；讀取不等於開始計時；用真的提交重跑準備資料的那幾列
  - #1319：試標結束或任務已完成時能不能寫；本單只讀
  - #1258：沿用 `summarise` 與 `SUMMARY_MAX_LENGTH`，把自己讀作答的檔案加進「答案隔離」
  - #775：04-01-S22 的篩選與搜尋控制項；摘要用同一個 `summarise`
  - #1228：S45、07-01-S104 的 (4)；審核員較長的進度在窄桌面自己一列；`WORKSPACE_GRANT` 加審核員，或另開端點；審核員的左欄、麵包屑與兩組說明
  - #781：右欄標題換成兩個頁籤；頁籤的例外處置模式；和 #782 之中後做完的那一張結清 07-02-S64（記在 #782）
- `ops` 更新 `docs/specs/` 的 04、05、06、07 模組索引裡 04-01、04-02、05-03、06-02、07-01、07-02 的實作進度。歸檔前從主規格重新複製本單改過的條文；#773 要先歸檔。
- PR 本文列出 ui §待維護者確認（W1 到 W11，已解決的註明）、補寫的文字 N1 到 N10，與 clarification 的四題。
