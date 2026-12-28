# Tasks

依據：行為看 `specs/`，做法看 [design.md](./design.md)（下稱 D）與 [system-design.md](./system-design.md)（下稱 sd），欄位看 [api-contract.md](./api-contract.md)，畫面看 [ui-design.md](./ui-design.md)（下稱 ui），裁定看 [clarification.md](./clarification.md)（Qn、Pn）。

## 怎麼分工

一位後端（遷移由他以 `dba` 的規則做）、一位前端，同一個資料夾，各自以路徑 `git add`，不同時提交。升版說明（7.2）由 `technical-writer`。

| 線   | 群組       | 只改這些                                                                                                                                                                                                                                                                                               | 什麼時候開始                                                 |
| :--- | :--------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------- |
| 後端 | 1、2、3、5 | `backend/`；`docker-compose.yml`、`docker-compose.prod.yml`、`.github/workflows/ci.yml`、`critical-coverage.json`；`scripts/measure-annotation-reads.mjs` 與它的測試；字典、ER、`backend-modules.mdx`、`endpoint-authorization.mdx` 與契約副本；`frontend/src/api/generated/`；`e2e/shared/task_db.py` | 馬上：1.1，接著 1.2、1.3。等機器的時候做 2.1                 |
| 前端 | 4、6       | `frontend/src/` 其餘的檔案、`frontend/nginx.conf` 與它的測試、`e2e/` 其餘的檔案、`design/system/` 的元件文件、`frontend-routes.mdx`、`style-map.json`、`scenario-ledger.json`                                                                                                                          | 馬上：4.1、4.2、4.3、4.4、4.6，不等量測；4.5 等 2.1 的案例檔 |
| 兩人 | 7          | 只修檢查發現的問題與衝突                                                                                                                                                                                                                                                                               | 群組 5、6 之後                                               |

**量測擋住的**是 2.2 之後的後端與 6.1 之後的畫面：1.2 或 1.3 沒過就停下回報；唯一的例外是**現在的發布**（還沒有搜尋的字）自己就鎖住超過 40 秒：1.2 停在那裡、把數字回報主 session，後端其他的 task 照做（Q14）。第 5 組之後做第一次審查，過了才做第 6 組。

`frontend/src/lib/` 與 `frontend/src/components/ui/` 是共用層：4.1、4.2、6.1 進行時不能有另一張改相同檔案的單。#1317 改的是同一層的別的檔案，沒有重疊。

### 和 #1317 同時改到的檔案

照 `feat/annotation-submission` 的 `65ce4b5a2` 比的。**它先合併**（Q12），本單照這張表併入。

| 檔案                                                                                                                                                                | 它改什麼、本單改什麼                                                                                         | 怎麼處理                                                     |
| :------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :----------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------- |
| `TK/repository/annotator_share.py`                                                                                                                                  | 它把 `holds` 換成 `slot_of`，加 `next_unsubmitted`；本單在 `ShareItemRow` 加名額，加 `light_rows`、`rows_of` | 不同的函式，兩邊都留。本單不用 `holds`                       |
| `TK/` 的 `repository/__init__.py`、`schemas/__init__.py`、`service/__init__.py`                                                                                     | 各加自己的名稱                                                                                               | 只加自己的，不重排；沒有要加的就不碰                         |
| `BT/lint/test_annotation_list_readers.py`                                                                                                                           | 它加「讀自己的作答只有一處」；本單不改                                                                       | 併入後照樣要通過；清單這一路不得 import `own_answer`         |
| `BT/lint/test_answer_isolation_paths.py`、`critical-coverage.json`                                                                                                  | 前者只有本單改；後者兩邊都加檔案                                                                             | 只加自己的列                                                 |
| `BT/support/` 的 `annotation_volume.py`、`annotation_work.py`、`leak_calls.py`                                                                                      | 它把大量資料的案例搬到 `volume_cases.py`；本單讓大量資料有搜尋的字，清單的呼叫多搜尋與時區                   | 以它的版本為底，只加自己的部分                               |
| `scripts/measure-annotation-reads.mjs` 與它的測試                                                                                                                   | 兩邊都加量測的案例                                                                                           | 只加自己的案例                                               |
| `frontend/nginx.conf`                                                                                                                                               | 它給存草稿與送出各放寬大小；本單給發布 300 秒                                                                | 不同的路徑，各一段                                           |
| `AL/annotation-list-cache.ts`                                                                                                                                       | 它加 `dropAnnotationListReads`：送出後忘掉這個任務的清單；本單不改                                           | 快取鍵的第一項維持原本的路徑，本單只在後面加語言，它才找得到 |
| `FE/features/annotation/index.ts`                                                                                                                                   | 它多匯出幾個；本單沒有要匯出的                                                                               | 不碰                                                         |
| `e2e/annotation/` 的 `annotation-list.spec.ts`、`annotation-list-layout.spec.ts`、`annotation-list-access.spec.ts`                                                  | 它把準備好的送出換成真的 `doWork`；本單加自己的旅程                                                          | 以它的版本為底；本單只加新的 `test`，搜尋的放新檔            |
| `.github/workflows/ci.yml`、`CHANGELOG.md`、`scenario-ledger.json`、`e2e/shared/task_db.py`                                                                         | 各加自己的                                                                                                   | 只加自己的步驟、條目、列與子命令                             |
| `backend/openapi.json`、`docs/diagrams/architecture/api.openapi.json`、`FE/api/generated/`                                                                          | 都是產生的                                                                                                   | 不手動解衝突：取 `main` 的版本，再跑 `pnpm api:sync`         |
| `docs/diagrams/architecture/` 的 `data-table-dictionary.mdx`、`database-schema.er.json`、`backend-modules.mdx`、`endpoint-authorization.mdx`、`frontend-routes.mdx` | 各改自己的節                                                                                                 | 決策紀錄兩邊都留；張數、欄數、外鍵數合併後重算               |

**工作區回到清單**：它送出後忘掉清單，所以回來是載入中、不是舊的列；6.3 的 S22 照這樣驗。

**S92、S95、S111**：它合併之後，三條都能用真的儲存與送出驗完，不必留給後面。先以準備好的歷程寫測試；它的程式一到本分支，就把這三條的準備資料換成它的 `BT/support/annotation_writes.py`（S92、S111，用注入的時鐘）與 `e2e/shared/annotation-work.ts` 的 `doWork`（S95），斷言不改。本單先合併時，由 #1317 合併前換。

### 和其他單

| 單                  | 會碰到什麼                                                                             | 怎麼處理                                               |
| :------------------ | :------------------------------------------------------------------------------------- | :----------------------------------------------------- |
| #1312、#1280、#1295 | 各多一個 revision                                                                      | 後合併的改接，做法在 design §Migration Plan            |
| #1312、#1280        | 清資料與列出表名的名單、`e2e/shared/task_db.py`、契約、字典與 ER                       | 只加自己的列；總數重算                                 |
| #1295               | 刪除資料集版本的項目；也可能加每日工作（`backend/app/worker.py` 與兩個列出名單的測試） | 外鍵會一起刪本單的列，後合併的多驗一次；名單只加自己的 |
| #1258               | `frontend/nginx.conf` 的 `task-publications`                                           | 同一段，大小與 300 秒都在（R6）                        |

### 共同約定

- **路徑**：`TK/` 是 `backend/app/modules/task/`，`BT/` 是 `backend/tests/`，`IT/` 是 `backend/tests/integration/task/`，`FE/` 是 `frontend/src/`，`AL/` 是 `frontend/src/features/annotation/annotation-list/`。Python 用 `uv`，JavaScript 用 `pnpm`；不新增套件，唯一的例外是 `tzdata` 改成所有平台都裝（3.4，R1）
- **先紅後綠**：先寫失敗的測試，確認紅燈是因為行為還沒做，再實作；同一個 task 交付測試與實作。弄壞的既有測試在同一個 task 裡改
- **編號**：`[04-01-S<n>]`、`[03-02-S271]` 只標在下方對照表那一則主責測試；其他只寫 Scenario 名稱
- **測試的份量**：`uv run pytest -n 2`；Vitest 一律 `--maxWorkers=2`。本機只跑 task 列出的檔案，全部的測試由 CI 證明
- **兩輪**：`cd backend && uv run pytest -n 2 <檔案>`，與 `cd backend && TEST_DATABASE_URL=postgresql+asyncpg://… uv run pytest -n 2 <檔案>`（`docker run postgres:16`，自己的資料庫），PostgreSQL 那一輪 0 skipped
- **E2E**：自己的埠，不留追蹤檔：`E2E_BASE_URL=http://localhost:5238 E2E_API_URL=http://localhost:8238 pnpm --filter e2e exec playwright test --trace=off <檔案>`
- **`machine.lock`**（路徑由主 session 派工時給）：E2E、後端全套、建映像檔與量測之前先取得，跑完就放掉；別人握著時等，不搶
- **量測**（1.2、1.3、7.1）：拿到鎖之後還要機器安靜。先記平均負載，高於核心數的一半就不量；同時沒有別人跑測試
- **不寫固定等待**：用注入的時鐘、假時鐘、可放行的回應，或會自己重試的斷言
- **後端檢查**：`cd backend && uv run ruff check . && uv run ruff format --check . && uv run mypy --strict app tests/support && uv run lint-imports && uv run pytest -m lint -p no:xdist tests/lint && uv run pytest tests/unit/test_size_limits.py`
- **前端檢查**：`pnpm --filter frontend lint && pnpm --filter frontend typecheck && pnpm --filter frontend build`；單檔測試用 `cd frontend && pnpm exec vitest run --maxWorkers=2 <檔案>`
- 不能搜尋的內容用 `CANARY-` 開頭的記號

## 1. 核對與量測：沒過關就停

- [x] 1.1 2026-12-24 已對過兩次（`clarification.md` §對齊已合併的程式、§開工前最後一次對齊），只補看 `7429b6f60` 之後進 `main` 的提交：#778 若在檢查時又改了 `item_texts.py`、`test_answer_isolation_paths.py`，與規格頁 04-01、03-02 的字。把「相同／不同／沒有」寫進 issue #1338；有不同就停下回報，不自己轉接。驗證：`uv run alembic heads` 只有 `c6f2a9d41b73`；`pnpm exec openspec validate annotator-list-view --strict` 沒有「Archive would refuse」；`pnpm check:er`（D1） [@backend-developer]
- [x] 1.2 量發布。暫時的程式：以設定版本為鍵的表、照 D3 分批寫（讀取每次最多 100 筆，寫入每批 500 筆）、鎖裡只數一次。在 1 GB、2 CPU 的正式映像檔、兩種資料庫，量 200,000 筆合計 400 MB、三位標記員，抽整份的第一次試標與正式標記各三次；另量每一個輸入欄位都是數字的資料（照檔案的寫法解開會慢十倍）。**先量現在的發布當底**（#1200 量到整個請求 36 秒與 19 秒）。記下：鎖住任務的時間、其中計數的時間、鎖住之前整理的時間、整個請求、記憶體最高值；整理期間另一個人讀清單的時間，與另一條連線寫入有沒有失敗；既有的補齊每 400 MB 要多久。上限是 D1 的表。驗證：指令、負載與每一次的數字寫進 sd §花多少 與 issue #1338；**任何一項超過就停下回報**，底自己就超過 40 秒時照 Q14；暫時的程式不提交（D1、D3；Q7、Q14） [@backend-developer]
  - 2026-12-24 已在安靜的機器量兩次，數字在 sd §花多少。整理、整個請求、同時的寫入與補齊都在上限內。另外兩項由主 session 於 2026-12-24 裁定，維護者可覆核：鎖住 40 秒是現在的發布本來就有的事，搜尋的字最多讓它多 5 秒（量到多 1 到 4 秒）；確認備妥的上限由 1 秒改為 2 秒（最慢 1.44 秒）
- [x] 1.3 量搜尋。用 1.2 留下的資料，在同樣的容器量 spec `annotation-list-search`「最大的資料量在上限內」的每一種，另量**沒有搜尋的一頁 100 筆、每筆 1 MB 的數字清單**，`id` 分成文字與數字兩種；再量**整份 200,000 筆都有字、他只有 20 筆**的試標，看從文字那張表出發會不會太慢，超過時改由他的名額出發再量一次（#1279 量到 50 筆約 2.1 秒，100 筆已經接近 PostgreSQL 的 5 秒）。驗證：同 1.2；**任何一種超過就停下回報，後面的 task 都不做**（D1；sd §花多少） [@backend-developer]
  - 2026-12-24 已在安靜的機器量兩次，兩種資料庫的每一種都在上限內，數字在 sd §花多少

## 2. 資料表與發布（後端，和第 4 組可平行）

- [x] 2.1 `TK/item_summary.py` 加 `search_entry` 與 `search_needs_spelling`。`pick_text` 只取**一個**欄位，而且第 1 則是空白就跳過整個對話串，所以不能直接拿來搜尋：把它裡面「一個值變成字」那一段（`_picked`、`_thread_turns`）開放出來共用，搜尋對每一個欄位各問一次，對話串取全部的發言。不另寫一份；建 `BT/contracts/list_title_cases.json`（文字、數字的寫法、陣列、物件、對話串、空的發言者、`@名字`）。先寫失敗的 `BT/unit/task/test_item_summary.py`（案例檔）與 `BT/unit/task/test_item_search_entry.py`：每一種形狀的搜尋字、不會跨欄位湊出一個詞、控制字元、只有 A 到 Z 換小寫、沒有點名輸出與沒有用途的欄位，並讓 `summarise` 跑那份案例檔；第 1 則是空白、後面有字的對話串搜得到後面的字；`thread_field_map` 指的欄位整欄就是文字。#1279 的案例斷言不改。驗證：兩個檔（D2、D5） [@backend-developer]
- [x] 2.2 `TK/models/item_search_texts.py` 與一個 revision：只建空的 `task_item_search_text`（複合主鍵，資料在前；兩個 CASCADE 外鍵、索引、CHECK），不寫資料；接在 `c6f2a9d41b73` 之後。SQLite 開頭先刪掉中斷時留下的同名表，降版用 `IF EXISTS`。先寫失敗的 `BT/integration/test_item_search_text_migration.py`：「升到最新後有一張空的搜尋文字表」「升降版中斷後可以重跑」（自己的 SQLite 檔，兩輪都跑；先看它在沒有開頭那一步時失敗）「搜尋用的字擋下不合法的列」（六種）「資料刪除時搜尋用的字一起刪」。同一個 task 改列出表、約束名稱與前後版的既有測試（含 `test_task_creation_migration.py` 的 `chain`），清資料的名單加這張表；字典與 ER 標記已落地與 revision。驗證：兩輪；`uv run alembic heads` 只有一個；`pnpm check:er && pnpm check:specs`（D2、D7；Q8；等 1.2、1.3 過關） [@dba]
- [x] 2.3 `TK/repository/search_texts.py`（`missing`、`add`、`count`、`versions_in_use`）與 `TK/service/search_texts.py` 的 `SearchTextWriter`（`is_complete`、`fill`）；`TK/service/item_texts.py` 加 `search_entries`，以 `iter_public_values` 一次解一筆，解完就變成字，不留著整批，取字在另一個執行緒。每一批：看哪些還沒有 → 只讀缺的 → 結束讀取的交易 → 寫入並提交；寫到別人剛寫好的列時退回那一批、重看一次。先寫失敗的 `IT/test_search_texts.py`：每一筆恰好一份、再跑一次沒有讀內容、寫到一半中斷後只補缺的、兩條真的連線同時補同一個版本不互等也不重複（PostgreSQL；SQLite 依序）、SQLite 讀完到寫入之間有別人提交仍寫得進去、解不開的一筆丟錯而且訊息沒有內容。測試與 E2E 直接寫資料表的準備資料，由一個輔助函式 `BT/support/search_texts.py` 呼叫同一個 `fill`，`e2e/shared/task_db.py` 也用它。驗證：該檔兩輪（D2、D3；等 2.1、2.2） [@backend-developer]
- [x] 2.4 發布。`TK/service/publication.py`：條件與抽選都過、寫入第一列之前以 `is_complete` 數一次；不齊就退回、放開鎖、`fill`、從頭再走，至多三次，之後回既有的 `409`。不加 `bulk_write`，寫入的部分不變；檔頭的說明跟著改。先寫失敗的 `IT/test_task_publication_search_texts.py`：spec `task-publication`「發布之前先備妥搜尋的字」的前六個 Scenario，另加「設定連續改三次時回 `409`」「鎖住之後沒有讀資料集的內容」（監聽 SQL）「發布的回應與紀錄檔沒有提到備妥」。驗證：以上與 `IT/test_task_publication*.py` 兩輪，**既有的測試一則都不改**，包含「儲存抽樣設定和發布同時發生」（D3；Q7；等 2.3） [@backend-developer]
- [x] 2.5 補齊的指令與容器。`backend/app/scripts/fill_search_texts.py`：任務目前那一輪凍結的版本，字不齊的以 `fill` 補；只讀資料庫的設定；一個版本失敗時記下來、繼續補其他的、以 `0` 結束，資料庫錯誤以非 `0` 結束；只印設定版本的識別碼與筆數。`docker-compose.yml` 與 `docker-compose.prod.yml` 的 `migrate` 改成升版成功後接著跑它。先寫失敗的 `IT/test_fill_search_texts.py`：「沒有備妥的可以補回來」「一個任務的資料有問題不擋住其他的」、資料庫連不上時非 `0`、輸出沒有任何 `CANARY-`；`scripts/tests/compose-migrate.test.mjs`：兩份檔案的指令相同、升版失敗就不補、後端與 worker 仍等它成功；`.github/workflows/ci.yml` 的 `compose` job 加「升版之後接著補齊搜尋的字」（兩層各一次）。驗證：以上兩輪；`node --test scripts/tests/compose-migrate.test.mjs scripts/tests/ci-workflow.test.mjs`；本機在 Lite 層走一次（D7；Q8；spec `container-runtime`；等 2.3） [@backend-developer]
- [x] 2.6 每日清理。`TK/service/search_texts.py` 的 `UnusedSearchTexts` 與 repository 的 `delete_unused`（同步、分批、有時間上限），`TK/tasks.py` 的 `purge_unused_search_texts`，登記在 `backend/app/worker.py`。先寫失敗的 `IT/test_search_text_cleanup.py`：「沒有人用的字每天清掉」、退回草稿後開了新一輪時舊的清掉、整理到一半時清理不會刪到、時間到了就停而隔天接著做、紀錄只有筆數；改列出每日工作的 `BT/unit/test_worker_assembly.py` 與 `BT/unit/test_run_daily_jobs.py`。`docs/diagrams/architecture/backend-modules.mdx` §每日排程 加一列。驗證：以上兩輪；「後端檢查」（D4；Q7；等 2.3） [@backend-developer]

## 3. 清單的讀取（後端，和第 4 組可平行）

- [x] 3.1 摘要。`TK/service/item_texts.py` 的 `list_summaries`：編號與摘要**一次讀完**（`iter_public_values`，`summary_columns(allow_id=…)` 加 `id`），不是先 `labels` 再讀第二次；沒有文字時給同一列的編號；`TK/schemas/annotation_list.py` 的 `summary`、`TK/service/annotation_items.py`；`TK/router/annotation_list.py` 帶 `Vary: Accept-Language`。先寫失敗的 `IT/test_annotation_item_summaries.py`（資料經真的匯入與發布）：`[04-01-S75]`～`[04-01-S86]`、`[04-01-S114]`、`[04-01-S194]`；1,000 與 1,001 個字元；一頁只讀一次公開內容（數查詢句數）。`labels` 沒有別人用了就拿掉。驗證：以上與 #773 的 `IT/test_annotation_items.py` 兩輪（sd §摘要；等第 2 組） [@backend-developer]
- [x] 3.2 最後動作。`TK/repository/annotator_share.py` 的列多帶名額；`lastAction`、`lastActivityAt` 只經 `HistoryReader.activity`：檢視者由 `HistoryReader.viewer(任務, 帳號, 作用角色)` 取得（回 `None` 時照 `find_granted_task` 回找不到），不自己建 `HistoryViewer`；一次最多 100 個名額，等於一頁的上限；回傳沒有固定順序，照自己那一頁的順序取值，沒有的給 `null`。都在同一個 `read_snapshot` 裡，多三句查詢。先寫失敗的 `IT/test_annotation_item_activity.py`：`[04-01-S91]`、`[04-01-S92]`、`[04-01-S93]`、`[04-01-S105]`、`[04-01-S106]`（含改派）、`[04-01-S107]`、`[04-01-S111]`、`[04-01-S112]`。S92、S111 先以 `BT/support/history.py` 準備，#1317 到本分支後換成真的儲存與送出（見上）。驗證：該檔兩輪（D8；等 3.1） [@backend-developer]
- [x] 3.3 `TK/search_rules.py`：搜尋字串的整理、狀態與時間的比對、切頁；建 `BT/contracts/list_time_cases.json`。先寫失敗的 `BT/unit/task/test_search_rules.py`：先去空白再算 200 個碼位、「日光節約前後照當時的時間」、跨日、切頁不重複不遺漏；`BT/contracts/test_list_labels.py`：狀態的字和前端語言檔逐字相同。驗證：兩個檔（D5；Q3） [@backend-developer]
- [x] 3.4 搜尋。`TK/service/item_search.py`、`TK/repository/search_texts.py` 的 `matching`、`annotator_share.py` 的 `light_rows` 與 `rows_of`、端點的 `search` 與 `timeZone`；以 `uv add tzdata` 讓它在所有平台都裝，拿掉只給 Windows 的重複宣告（若有）。先寫失敗的 `IT/test_annotation_item_search.py`：`[04-01-S68]`、`[04-01-S69]`、`[04-01-S70]`（三種）、`[04-01-S71]`、`[04-01-S87]`、`[04-01-S103]`、`[04-01-S104]`、`[04-01-S115]`、`[04-01-S223]`（六種），「萬用字元與引號照字面比對」「搜尋加篩選翻完每一頁」「兩種資料庫的結果相同」（寫定的預期結果）「平台先去空白再算長度」「搜尋的參數不對」「用列號的清單搜得到列號」「備妥的字不齊時不少找」（含紀錄檔寫出設定版本與指令）「發布之後立刻搜得到」「瀏覽器回報的舊時區名稱也認得」（六個；測試關掉系統的時區資料，只留套件，先看它在沒有套件時失敗）。`.github/workflows/ci.yml` 的 `compose` job 在真的映像檔裡加一步，六個舊名各載入一次。驗證：該檔兩輪；`node --test scripts/tests/ci-workflow.test.mjs`；本機建一次映像檔跑那一步（D5、D6；R1、R3；等 3.2、3.3） [@backend-developer]
- [x] 3.5 範圍與隔離。`IT/test_annotation_items.py` 加 `[04-01-S36]`、`[04-01-S63]`、`[04-01-S64]`。新增 `IT/test_annotation_item_isolation.py`：`[04-01-S35]`；`[04-01-S195]` 剩下的一半（搜尋與兩欄，三種人；開啟與篩選由 #773 驗過）；`[03-02-S254]` 的清單標題與摘要那一半（#1200 移交；標記員；審核員目前是空的一頁）；沿用 `BT/support/annotation_world.py` 的兩份世界；**改** #773 的 `IT/test_annotation_list_isolation.py`：`_questions` 加搜尋的幾種，`_reprs` 加新的物件，允許的欄位名單多三個；「五種不能搜尋的內容和不存在的詞逐字相同」「只差答案與切分的資料集搜尋相同」「備妥的字裡沒有不能搜尋的內容」（新表、回應、標頭、SQL 參數、紀錄檔）。**弄壞給它看**：分別讓 `search_entry` 多讀輸出欄位、拿掉「自己的名額」條件，測試都要失敗，記進 PR、不提交。`BT/lint/test_answer_isolation_paths.py` 的 `COLUMNS` 加 `search_text`、`ROWS` 加 `TaskItemSearchText`，先看它點名沒有列的檔案；`critical-coverage.json` 的答案隔離加 `TK/repository/search_texts.py`、`TK/service/search_texts.py`、`TK/service/item_search.py`（`item_summary.py` 與 `item_texts.py` 已經在裡面）。`DOORS` 不必加：最後動作不含內容。`BT/lint/test_annotation_list_readers.py` 從入口跟著 import 走，要照樣通過，不加例外。驗證：以上兩輪；`node --test scripts/tests/check-critical-coverage.test.mjs`；「後端檢查」（`AGENTS.md` Hard Rule 5、6；等 3.4） [@backend-developer]
- [x] 3.6 大量資料。`IT/test_annotation_item_volume.py`：「搜尋的句數固定」、兩種資料庫都照順序讀文字那張表，PostgreSQL 有與沒有統計各一次；整份都有字而他只有 20 筆的也看。`scripts/measure-annotation-reads.mjs` 與 `scripts/tests/measure-annotation-reads.test.mjs` 加搜尋的幾種與一頁 100 筆 1 MB 的數字清單，`BT/support/annotation_volume.py` 直接寫資料表，所以要一起寫字與歷程事件。驗證：該檔兩輪；`node --test scripts/tests/measure-annotation-reads.test.mjs`（sd §花多少；等 3.5） [@backend-developer]

## 4. 不需要新契約的前端（和第 2、3 組可平行）

- [x] 4.1 搜尋框。`FE/lib/use-keyword-box.ts` 加輸入法裡還沒選定的字不套用：回傳給 `<input>` 用的選字事件，不開始算 0.3 秒，選定才算；只有拉丁字母、數字、標點或完整韓文音節時照樣停頓後套用（Q15）；這時改了其他條件，照舊寫最後能套用的字。不論是哪一種字，選定或放棄之前都不改框裡的字。`use-task-list-params.ts`、`use-user-list-params.ts` 與兩個工具列把事件接上。先寫失敗的 `FE/lib/use-keyword-box.test.ts` 三則：選字超過 0.3 秒沒有套用、選定後只套用一次、選字中網址從外面變了不改框裡的字；`use-task-list-params.test.tsx`、`use-user-list-params.test.tsx` 各加「選字途中不寫進網址」，任務列表再加「任務列表的網址帶太長的關鍵字」（既有行為，先證明它現在就過）。**既有的測試一則都不改**。驗證：以上與 `task-list-toolbar.test.tsx`、`user-list.test.tsx`；`git diff` 顯示既有的測試檔只有新增；「前端檢查」（D9；Q4、Q6、R4；spec `page-url-params`） [@frontend-developer]
- [x] 4.2 `FE/components/ui/status-pill.tsx` 與展示頁的樣本，`AL/completion-status-pill.tsx` 改用它、外觀不變。先寫失敗的 `status-pill.test.tsx`、`FE/pages/dev-gallery/completeness.test.tsx` 與 `dev-gallery-page.test.tsx`（二十八個區塊、「Status Pill 區塊展示每一種色調」）。同一個 task 改 `design/system/components/status-pill.md` 的「程式實作」、`design/system/MASTER.md` 的對照表與 `design/system/screen-inventory.md`。驗證：以上與 `completion-status-pill.test.tsx`；`node scripts/check-component-reuse.mjs`（ui §元件樹；spec `component-gallery`） [@frontend-developer]
- [x] 4.3 `FE/features/annotation/history-actions.ts`、`history-action-pill.tsx`、`last-activity.tsx` 與兩種語言的字；「無法裁決」放 `common` 的審核決策那一組。先寫失敗的 `history-actions.test.ts`：`[04-01-S110]`（文字同源；審核員在自己的清單上看到的由 #776 驗）；`history-action-pill.test.tsx`：`[04-01-S108]`、`[04-01-S109]`（以準備的顯示資料，含審核員查看的那一種）；`last-activity.test.tsx`：`[04-01-S94]`、`[04-01-S95]`。驗證：三個檔；「前端檢查」（ui §處理狀況；等 4.2） [@frontend-developer]
- [x] 4.4 `AL/summary-cell.tsx`：三行截斷、實際超出才有「展開全文」、按了不進工作區、Enter 與空白鍵、最小寬度可以由外面給。先寫失敗的 `AL/summary-cell.test.tsx`（以假的高度驗出現與消失、名稱與 `aria-expanded`、當純文字畫；展開狀態跟著那一筆，不跟著列的位置）。真的版面由 6.3 驗。驗證：該檔（ui §文本摘要、W2） [@frontend-developer]
- [x] 4.5 `FE/features/task-management/task-new/field-preview/list-title.ts` 加發言者前綴。先寫失敗的 `list-title-dialogue.test.tsx`：`[03-02-S271]`；`list-title.test.ts` 跑 `backend/tests/contracts/list_title_cases.json`（「預覽和標記清單的摘要相同」）。驗證：兩個檔與 `list-title-preview.test.tsx`（spec `task-creation`；等 2.1 的案例檔） [@frontend-developer]
- [x] 4.6 發布等 300 秒。畫面那一半 #1200 已經做好（`use-publish-task.ts` 的 `PUBLICATION_TIMEOUT_MS`），只剩入口：`frontend/nginx.conf` 給 `/api/v1/tasks/{taskId}/task-publications` 一段設定，有 `proxy_read_timeout 300s`；#1258 也改這個路徑的大小，已經合併時**加在同一段**，一個路徑只能有一段（R6）。先改 `scripts/tests/nginx-task-limits.test.mjs`：它現在斷言這個路徑**沒有**特別的設定，改成有 300 秒；只有它與既有的三個（`tasks`、`task-guideline`、`task-dataset`）是 300 秒、它只對到一段設定、#1258 的大小（有的話）還在。驗證：該檔、既有的 `use-publish-task.test.tsx`；`bash scripts/check-security-headers.sh` 照它的說明通過（D10；Q1、R6；#1317 也改這個檔的別的路徑） [@frontend-developer]

## 5. 契約（等第 2、3、4 組）

- [x] 5.1 依實作校正 `docs/diagrams/architecture/backend-modules.mdx`（§04-01 標記清單的搜尋與處理狀況 拿掉「規劃中」、張數、發布那一節）與 `endpoint-authorization.mdx`；重新產生 `openapi.json` 與前端型別並確認與 `api-contract.md` 一致。驗證：`pnpm api:sync` 之後再跑一次沒有差異；`pnpm check:specs`；「後端檢查」；「前端檢查」 [@backend-developer]

**第一次審查在這裡**：後端、產生的用戶端與第 4 組。沒有阻斷的意見才做第 6 組。

## 6. 接上畫面

- [x] 6.1 先改 `docs/diagrams/architecture/frontend-routes.mdx`（ui §常駐文件異動）。已經有、直接用而不重寫的：頁面留著時的焦點、游標、框裡的字與捲動（#1395）；`use-keeps-old-rows.ts` 與 `areaOf`（舊的列留著，空的或失敗時換成骨架）；`useRequestListFocus` 與 `TABLE_TARGET`（兩顆「清除篩選」）；`useClearFilters`；`annotatorStatusFilter`；頁次超過時回第 1 頁。`FE/lib/annotation-address.ts`：`q` 去掉空白後超過 200 個字當作沒有、匯出狀態清單；`AL/use-annotation-list-params.ts`、`use-annotation-list.ts`：狀態、用 `useKeywordBox` 的搜尋、清除時連還沒套用的字一起清、送時區、語言加在快取鍵的最後。先寫失敗的 `annotation-address.test.ts`、`AL/use-annotation-list-params.test.tsx`、既有的 `AL/use-annotation-list.test.tsx`：「只畫最後一次的結果」、清除後 0.3 秒內不會又寫回去、有搜尋才送時區、讀不到時區送 `UTC`。驗證：以上；`pnpm check:specs`（ui §畫面狀態） [@frontend-developer]
- [x] 6.2 `AL/annotation-toolbar.tsx`、`annotation-columns.ts`、`annotation-table.tsx`、`annotation-table-skeleton.tsx`、`annotation-list-view.tsx`。先寫失敗的 `AL/annotation-table.test.tsx`：`[04-01-S57]`、`[04-01-S58]`、`[04-01-S100]`；`AL/annotation-toolbar.test.tsx`：`[04-01-S65]`、選項由狀態清單產生、挑任務與審核員沒有這一列；`AL/annotation-list-view.test.tsx`：`[04-01-S102]`、「切換語言後搜尋照新的字」「讀螢幕聽得到結果」、兩種空的；既有的 `FE/app/annotation-list-page.list.test.tsx` 經真的外殼加：「停頓之後可以接著打」「用控制項換條件時舊的列留著」「原來是讀取失敗時換條件顯示載入中」（#1395 移交）「換條件後展開的列」「選字時不搜尋」。驗證：以上與 #773 的 `annotation-list-card.test.tsx`；「前端檢查」（ui §篩選列、§兩個新欄位；等 6.1） [@frontend-developer]
- [x] 6.3 E2E。`e2e/annotation/annotation-list-search.spec.ts`：`[04-01-S22]` 剩下的一半（用篩選與搜尋的控制項；網址與工作區那一半由 #773、#1279 驗過）、`[04-01-S66]`、`[04-01-S67]`、`[04-01-S72]`、`[04-01-S73]`、`[04-01-S74]`、`[04-01-S224]`（兩種）、「打字不堆瀏覽紀錄」「停頓之後可以接著打」（照 `e2e/app-shell/list-page-stays.spec.ts` 像人一樣打字，跨過 0.3 秒，捲動不變）；`annotation-list.spec.ts` 加 `[04-01-S61]`、`[04-01-S62]`；`annotation-list-layout.spec.ts` 加 `[04-01-S33]` 剩下的一半（加上兩欄之後；四欄時由 #773 驗過）、`[04-01-S88]`、`[04-01-S89]`（兩種）、`[04-01-S90]`、`[04-01-S101]`、「摘要不會窄到一行一兩個字」，375、768、1024、1440 整頁不左右滑。資料由 `e2e/shared/task_db.py` 準備。S95 在 #1317 到本分支後，加一段用 `doWork` 存草稿與送出、回清單看「已存草稿」「已送出」。驗證：三個檔 `--repeat-each=3` 通過（等 6.2） [@frontend-developer]
- [x] 6.4 校正 `style-map.json` 的 selector，跑 `node scripts/compare-prototype-impl.mjs openspec/changes/annotator-list-view/style-map.json`；篩選列的「清除篩選」與 W1 到 W3 人工核對。驗證：輸出寫進 PR，兩張例外表以外沒有差異（ui §版面與控制項對照；Q5；等 6.3） [@frontend-developer]

## 7. 最後的量測與核對

- [x] 7.1 以完成的程式、正式的映像檔再量一次：1.2 的每一項經公開的入口，照 D1 的上限（鎖住 40 秒、整理 150 秒、整個請求 240 秒），同時的寫入沒有失敗、`node scripts/measure-annotation-reads.mjs --compose docker-compose.yml` 與 `docker-compose.prod.yml`。驗證：全部在上限內，數字取代 sd §花多少 的試驗值並寫進 PR；超過就停下回報（D1；等第 6 組） [@backend-developer]
- [x] 7.2 `CHANGELOG.md` 的 Unreleased 以英文加一條升版事項：先停舊的服務；資料多時先單獨跑 `docker compose run --rm migrate`（不受 `--wait-timeout` 限制）再啟動，每 400 MB 要多久；中斷了再跑一次；沒有 `migrate` 容器的部署自己跑 `alembic upgrade head` 與 `python -m app.scripts.fill_search_texts`；漏了時只有搜尋會失敗，怎麼從紀錄檔看出來；`docs/development/workflow/local-development.mdx` 已有 #1327 的升版說明時只連過去，沒有就寫一段。驗證：照寫的指令在 Lite 層走一次，包含補齊的那一個，輸出寫進 PR；`pnpm check:specs`（design §Migration Plan） [@technical-writer]
- [x] 7.3 併入最新的 `origin/main`：有新的 revision 就照 design §Migration Plan 改接當時唯一的 head，`IT` 之外 `BT/integration/test_task_creation_migration.py` 的 `chain` 加一列，重跑遷移測試檔兩輪；字典與 ER 的張數、欄數、限制數從現況重算，兩邊的決策紀錄都保留（P6）；`frontend/nginx.conf` 的 `task-publications` 仍只有一段，大小與 300 秒都在（R6）。驗證：`node --test scripts/tests/nginx-*.test.mjs`；`uv run alembic heads` 只有一個；`pnpm check:er && pnpm check:specs` [@dba]
- [ ] 7.4 最後核對：下方 61 條與 03-02-S254 各有一則主責測試，`scenario-ledger.json` 結清本單的列，S109、S110 審核員那一半改指 #776，S92、S95、S111 已換成真的儲存與送出，本單先合併時在 #1317 留言；MODIFIED 的需求和主規格逐條比對，只差本單改的字。驗證：`pnpm check:scenarios --page 04-01,03-02` 沒有本單的項目；`pnpm exec openspec validate annotator-list-view --strict`；CI 全綠 [@backend-developer] （帳本與主規格已在歸檔時核對；CI 由主 session 在合併前以 PR 1441 確認，所以留著）
  - 2026-12-24：除了「CI 全綠」以外都核對過，沒有差異；CI 在最後一個 commit 全綠時由主 session 勾

## 對照：每一條的主責測試

| 驗收標準（04-01）                                                      | 主責                                                                              | task |
| :--------------------------------------------------------------------- | :-------------------------------------------------------------------------------- | :--- |
| S75、S76、S77、S78、S79、S80、S81、S82、S83、S84、S85、S86、S114、S194 | `IT/test_annotation_item_summaries.py`                                            | 3.1  |
| S91、S92、S93、S105、S106、S107、S111、S112                            | `IT/test_annotation_item_activity.py`                                             | 3.2  |
| S68、S69、S70、S71、S87、S103、S104、S115、S223                        | `IT/test_annotation_item_search.py`                                               | 3.4  |
| S36、S63、S64                                                          | `IT/test_annotation_items.py`                                                     | 3.5  |
| S35                                                                    | `IT/test_annotation_item_isolation.py`                                            | 3.5  |
| S195                                                                   | `IT/test_annotation_list_isolation.py`                                            | 3.5  |
| S110                                                                   | `FE/features/annotation/history-actions.test.ts`                                  | 4.3  |
| S108、S109                                                             | `FE/features/annotation/history-action-pill.test.tsx`                             | 4.3  |
| S94、S95                                                               | `FE/features/annotation/last-activity.test.tsx`                                   | 4.3  |
| S57、S58、S100                                                         | `AL/annotation-table.test.tsx`                                                    | 6.2  |
| S65                                                                    | `AL/annotation-toolbar.test.tsx`                                                  | 6.2  |
| S102                                                                   | `AL/annotation-list-view.test.tsx`                                                | 6.2  |
| S22、S66、S67、S72、S73、S74、S224                                     | `e2e/annotation/annotation-list-search.spec.ts`                                   | 6.3  |
| S61、S62                                                               | `e2e/annotation/annotation-list.spec.ts`                                          | 6.3  |
| S33、S88、S89、S90、S101                                               | `e2e/annotation/annotation-list-layout.spec.ts`                                   | 6.3  |
| 03-02-S254 的清單那一半                                                | `IT/test_annotation_item_isolation.py`                                            | 3.5  |
| 03-02-S271                                                             | `FE/features/task-management/task-new/field-preview/list-title-dialogue.test.tsx` | 4.5  |

之前驗過一半的：

| 條目 | 之前驗過的                                                  | 本單驗的                                         |
| :--- | :---------------------------------------------------------- | :----------------------------------------------- |
| S22  | #773：連結帶著四個值；#1279：到達工作區、仍只有一個標記頁籤 | 用篩選與搜尋的控制項設條件，再走一次             |
| S33  | #773：四欄時的列高與對齊                                    | 加上摘要與處理狀況之後                           |
| S195 | #773：開啟清單、篩選與順序，三種人                          | 搜尋與新的兩欄，三種人                           |
| S101 | 沒有。#773 還沒有摘要，只驗過列高（S33）                    | 整條（#773 的 `acceptance.md` 寫明一半都沒有驗） |

## 留給後面的單

照 `proposal.md` §Impact 貼到各單。另外要說的：

- #776：`SearchTextRepository.matching` 換「哪些是我的」條件；`SummaryCell` 的最小寬度可以改；S110 剩下的一半
- #1317：本單先合併時，由它把 S92、S95、S111 換成真的儲存與送出
