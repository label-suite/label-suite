# Tasks

依據：行為看 `specs/`，做法看 [design.md](./design.md)（下稱 D）與 [system-design.md](./system-design.md)（下稱 sd），欄位看 [api-contract.md](./api-contract.md)，畫面看 [ui-design.md](./ui-design.md)（下稱 ui），裁定看 [clarification.md](./clarification.md)（Qn、Pn）。

共同約定：

- **路徑**：`TK/` 是 `backend/app/modules/task/`，`BT/` 是 `backend/tests/`，`IT/` 是 `backend/tests/integration/task/`，`FE/` 是 `frontend/src/`，`AL/` 是 `frontend/src/features/annotation/annotation-list/`。Python 用 `uv`，JavaScript 用 `pnpm`；不新增套件，唯一的例外是 `tzdata` 改成所有平台都裝（3.4，R1）
- **先紅後綠**：先寫失敗的測試，確認紅燈是因為行為還沒做，再實作；同一個 task 交付測試與實作。弄壞的既有測試在同一個 task 裡改
- **編號**：`[04-01-S<n>]`、`[03-02-S271]` 只標在下方對照表那一則主責測試；其他只寫 Scenario 名稱
- **兩輪**：`cd backend && uv run pytest <檔案>`，與 `cd backend && TEST_DATABASE_URL=postgresql+asyncpg://… uv run pytest <檔案>`（`docker run postgres:16`），PostgreSQL 那一輪 0 skipped
- **後端檢查**：`cd backend && uv run ruff check . && uv run ruff format --check . && uv run mypy --strict app tests/support && uv run lint-imports && uv run pytest -m lint -p no:xdist tests/lint && uv run pytest tests/unit/test_size_limits.py`
- **前端檢查**：`pnpm --filter frontend lint && pnpm --filter frontend typecheck && pnpm --filter frontend build`；單檔測試用 `cd frontend && pnpm exec vitest run <檔案>`
- 不能搜尋的內容用 `CANARY-` 開頭的記號。本機只跑 task 列出的檔案，全部的測試由 CI 證明
- 量測都在機器閒置時做：先記平均負載，高於核心數的一半就不量

**順序**：1 →（2、3）與 4 同時 → 5 → 第一次審查 → 6 → 7。第 2 組做完才做第 3 組。

**先看這裡**（2026-12-24 對過 #773、#1279、#1200、#1159 合併後與 #774 的程式，見 `clarification.md` §對齊已合併的程式）：

- **開工前要先有裁定的三題**：Q6（改網址時頁面會重新掛載，擋 4.1、6.1）、Q7（搜尋的字以設定版本為鍵，擋 1.2、2.2、2.3、2.4）、Q8（既有的執行由指令補，擋 2.2、3.6）。下面照現在的決議寫；裁定改了，先改這幾個 task 再動手
- **人**：後端一位、前端一位，可以同時；2.2、7.3 由 `dba`，7.2 由 `technical-writer`。1.2、1.3、7.1 要閒置的機器，先拿主 session 的鎖
- **和正在做的單相遇**：

| 單    | 都會改                                                                                                                                                                                                                                                                                             | 怎麼辦                                                                                                                                          |
| :---- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------- |
| #778  | `TK/service/item_texts.py`、`TK/service/__init__.py`、`TK/repository/annotation_tasks.py`（本單不改）、`BT/lint/test_answer_isolation_paths.py`、`critical-coverage.json`、`scripts/measure-annotation-reads.mjs`、`e2e/shared/task_db.py`、`TK/task_settings_rules.py`（本單只讀）；新的 revision | **它先合併**（Q4：本單動共用層，不和別的產品程式同時做）。本單的 revision 接它的；一定要先做時，只做第 1 組與 4.2、4.4、4.5，它們沒有共用的檔案 |
| #1385 | 前端 HTTP 出口、登入的守門；`lib/list-focus.ts` 只加一個呼叫的地方                                                                                                                                                                                                                                 | 沒有共用的檔案；6.1 的讀取沿用 `guarded-read.ts` 與 `read-failure.ts`，照它合併後的寫法                                                         |
| #1280 | 字典與 ER 的總數（同樣加一張規劃的表）、`endpoint-authorization.mdx`                                                                                                                                                                                                                               | 後合併的重算                                                                                                                                    |

## 1. 核對與量測：沒過關就停

- [ ] 1.1 確認 #1340、#773、#774、#1279 都已合併，併入 `origin/main`。逐項核對，把「相同／不同／沒有」寫進 issue #1338：2026-12-24 已對過一次（`clarification.md` §對齊已合併的程式），只補看那之後的提交。**規格頁**對 `specs/` 的 61 列加 03-02-S254，以及帳本裡 S22、S33、S101、S195 指到 #1338；**#773** 的 `AnnotatorShareRepository`、`ItemTextReader`、`sample_label`、`annotation-address.ts`、`use-annotation-list-params.ts`、`scripts/measure-annotation-reads.mjs`，發布的等待上限有沒有先放寬；**#774** 的 `HistoryReader.activity`；**#1279** 的「選欄位、取文字」是不是獨立的純函式、與語言無關、不截斷；歸檔後的 `annotation-list`、`annotation-list-access`、`annotation-navigation`、`component-gallery` 對本單的 MODIFIED，除了本單改的字之外逐字相同；字典與 ER 的起點（P6）。有不同就停下回報，不自己轉接。驗證：`uv run alembic heads` 只有一個；`pnpm exec openspec validate annotator-list-view --strict` 沒有「Archive would refuse」（D1） [@backend-developer]
- [ ] 1.2 量發布。以暫時的表與最短的寫入（#1279 的取字函式、`bulk_write`、讀取每次最多 100 筆，因為 `iter_public_values` 的上限是 100；寫入每批 500 筆），數字要照檔案的寫法時解開會慢十倍，所以另量「每筆都有數字」的資料；在 1 GB、2 CPU 的正式映像檔、兩種資料庫量：200,000 筆合計 400 MB、三位標記員，正式標記與「抽到整份」的試標各三次；**先量沒有文字的發布當底**（#1200 量到第一次試標整個請求 36 秒、正式標記 19 秒），再量加上之後的；記下鎖住任務的時間、整個請求的時間與記憶體最高值，SQLite 另以第二個連線同時寫入，看它有沒有失敗；再量既有執行的補齊。照 D1 的表判斷；要做 D4 時，正式標記與試標都改成 D4 的寫法再量一次。驗證：指令、負載與每一次的數字寫進 sd §花多少 與 issue #1338，並寫明「做 D4／不做 D4／停下」；暫時的程式不提交（D1、D4；Q2） [@backend-developer]
- [ ] 1.3 量搜尋。用 1.2 留下的資料，在同樣的容器量 spec `annotation-list-search`「最大的資料量在上限內」的每一種，另量**沒有搜尋的一頁 100 筆、每筆 1 MB 的數字清單**，`id` 分成文字與數字兩種（#1279 量到 50 筆約 2.1 秒，100 筆已經接近 PostgreSQL 的 5 秒）。驗證：同 1.2；**任何一種超過就停下回報，後面的 task 都不做**（D1；sd §花多少） [@backend-developer]

## 2. 資料表與發布（後端，和第 4 組可平行）

- [ ] 2.1 `TK/item_summary.py` 加 `search_entry` 與 `search_needs_spelling`。`pick_text` 只取**一個**欄位，而且第 1 則是空白就跳過整個對話串，所以不能直接拿來搜尋：把它裡面「一個值變成字」那一段（`_picked`、`_thread_turns`）開放出來共用，搜尋對每一個欄位各問一次，對話串取全部的發言。不另寫一份；建 `BT/contracts/list_title_cases.json`（文字、數字的寫法、陣列、物件、對話串、空的發言者、`@名字`）。先寫失敗的 `BT/unit/task/test_item_summary.py`：每一種形狀的搜尋字、不會跨欄位湊出一個詞、控制字元、只有 A 到 Z 換小寫、沒有點名輸出與沒有用途的欄位，並讓 `summarise` 跑那份案例檔；第 1 則是空白、後面有字的對話串搜得到後面的字；`thread_field_map` 指的欄位整欄就是文字。#1279 的案例斷言不改。驗證：該檔（D2、D5） [@backend-developer]
- [ ] 2.2 `TK/models/run_item_texts.py` 與一個 revision：建表、CHECK、索引，補齊還打得開的執行（R5）；規則是 migration 裡凍結的抄本；SQLite 開頭先刪掉上次留下的表。docstring 寫明 B5 要的列數量級、1.2 量到的時間、怎麼重跑與退回。先寫失敗的 `BT/integration/test_run_item_text_migration.py`：「既有的執行升級後搜得到」「降回再升級結果相同」「搜尋用的字擋下不合法的列」，抄本與 `search_entry` 跑同一組案例；`BT/integration/test_run_item_text_migration_resume.py`（自己的 SQLite 檔，兩輪都跑）：「補到一半中斷後重跑」（兩個中斷點）「降級中斷後重跑搜尋用的字」，先看它在沒有開頭那一步時失敗。同一個 task 改指名 head、列出表與約束名稱的既有測試，清資料的名單加這張表，字典與 ER 標記已落地與 revision。驗證：兩輪；`uv run alembic heads` 只有一個；`pnpm check:er && pnpm check:specs`（D7；P1；等 2.1） [@dba]
- [ ] 2.3 `TK/repository/run_texts.py` 的 `add`、`count` 與 `TK/service/run_texts.py` 的 `RunTextWriter`，接進 `TK/service/publication.py`；`bulk_write` 在鎖任務之前進去、`COMMIT` 之前離開，重送與被擋下的退回在它外面做，照 `TK/service/task_create.py` 的寫法（R2）；重送在整理之前就回原本的結果。`TK/service/item_texts.py` 加 `search_entries`，以 `iter_public_values` 一次解一筆、每次最多 100 筆，解完就變成字，不留著整批。先寫失敗的 `IT/test_run_texts.py`：「發布成功時每一筆都搜得到」、`COMMIT` 與重送的退回都在 `bulk_write` 之外（SQLite 的設定已經還原）、同一個鍵重送時沒有再讀資料集、兩個人同時送同一個鍵；`IT/test_task_publication_rollback.py` 多一個失敗點（「發布是全有或全無」）。準備資料一起寫字：`BT/support/trial_rounds.py`、`BT/support/annotation_work.py`、`e2e/shared/task_db.py`、`BT/integration/dataset/test_discarding.py`，由一個輔助函式做。驗證：以上與 `IT/test_task_publication*.py` 兩輪，既有斷言不改（D3；spec `task-publication`；等 2.2） [@backend-developer]
- [ ] 2.4 **只有 1.2 判定要做 D4 才做**，否則寫明「不需要」並附數字後打勾。`TK/service/prepared_texts.py`：暫存檔的寫入、讀回與刪除；接進正式標記與試標的發布，準備整份、只寫入選到的（R7）。先寫失敗的 `IT/test_prepared_texts.py`：鎖住之後沒有再讀資料集、準備時設定或資料集改了回 `409` 而且什麼都沒寫、用列號時號碼正確、試標只寫入抽到的那些、成功／失敗／取消之後暫存檔都不在、檔裡沒有任何 `CANARY-`、SQLite 在準備期間有別人寫入仍能發布。驗證：以上與 `IT/test_task_publication*.py` 兩輪（D4；Q2；等 2.3） [@backend-developer]

## 3. 清單的讀取（後端，和第 4 組可平行）

- [ ] 3.1 摘要。`TK/service/item_texts.py` 的 `list_summaries`：編號與摘要**一次讀完**（`iter_public_values`，`summary_columns(allow_id=…)` 加 `id`），不是先 `labels` 再讀第二次；沒有文字時給同一列的編號；`TK/schemas/annotation_list.py` 的 `summary`、`TK/service/annotation_items.py`；`TK/router/annotation_list.py` 帶 `Vary: Accept-Language`。先寫失敗的 `IT/test_annotation_item_summaries.py`（資料經真的匯入與發布）：`[04-01-S75]`～`[04-01-S86]`、`[04-01-S114]`、`[04-01-S194]`；1,000 與 1,001 個字元；一頁只讀一次公開內容（數查詢句數）。`labels` 沒有別人用了就拿掉。驗證：以上與 #773 的 `IT/test_annotation_items.py` 兩輪（sd §摘要；等第 2 組） [@backend-developer]
- [ ] 3.2 最後動作。`TK/repository/annotator_share.py` 的列多帶名額；`lastAction`、`lastActivityAt` 只經 `HistoryReader.activity`：檢視者由 `HistoryReader.viewer(任務, 帳號, 作用角色)` 取得（回 `None` 時照 `find_granted_task` 回找不到），不自己建 `HistoryViewer`；一次最多 100 個名額，等於一頁的上限；回傳沒有固定順序，照自己那一頁的順序取值，沒有的給 `null`。都在同一個 `read_snapshot` 裡，多三句查詢。先寫失敗的 `IT/test_annotation_item_activity.py`：`[04-01-S91]`、`[04-01-S92]`、`[04-01-S93]`、`[04-01-S105]`、`[04-01-S106]`（含改派）、`[04-01-S107]`、`[04-01-S111]`、`[04-01-S112]`。#1317 已經合併時，S92、S111 用真的儲存與送出。驗證：該檔兩輪（D8；等 3.1） [@backend-developer]
- [ ] 3.3 `TK/search_rules.py`：搜尋字串的整理、狀態與時間的比對、切頁；建 `BT/contracts/list_time_cases.json`。先寫失敗的 `BT/unit/task/test_search_rules.py`：先去空白再算 200 個碼位、「日光節約前後照當時的時間」、跨日、切頁不重複不遺漏；`BT/contracts/test_list_labels.py`：狀態的字和前端語言檔逐字相同。驗證：兩個檔（D5；Q3） [@backend-developer]
- [ ] 3.4 搜尋。`TK/service/item_search.py`、`TK/repository/run_texts.py` 的 `matching`、`annotator_share.py` 的 `light_rows` 與 `rows_of`、端點的 `search` 與 `timeZone`；以 `uv add tzdata` 讓它在所有平台都裝，拿掉只給 Windows 的重複宣告（若有）。先寫失敗的 `IT/test_annotation_item_search.py`：`[04-01-S68]`、`[04-01-S69]`、`[04-01-S70]`（三種）、`[04-01-S71]`、`[04-01-S87]`、`[04-01-S103]`、`[04-01-S104]`、`[04-01-S115]`、`[04-01-S223]`（六種），「萬用字元與引號照字面比對」「搜尋加篩選翻完每一頁」「兩種資料庫的結果相同」（寫定的預期結果）「平台先去空白再算長度」「搜尋的參數不對」「備妥的字不齊時不少找」（含紀錄檔寫出哪一次執行）「發布之後立刻搜得到」「瀏覽器回報的舊時區名稱也認得」（六個；測試關掉系統的時區資料，只留套件，先看它在沒有套件時失敗）。`.github/workflows/ci.yml` 的 `compose` job 在真的映像檔裡加一步，六個舊名各載入一次。驗證：該檔兩輪；`node --test scripts/tests/ci-workflow.test.mjs`；本機建一次映像檔跑那一步（D5、D6；R1、R3；等 3.2、3.3） [@backend-developer]
- [ ] 3.5 範圍與隔離。`IT/test_annotation_items.py` 加 `[04-01-S36]`、`[04-01-S63]`、`[04-01-S64]`。新增 `IT/test_annotation_item_isolation.py`：`[04-01-S35]`；`[04-01-S195]` 剩下的一半（搜尋與兩欄，三種人；開啟與篩選由 #773 驗過）；`[03-02-S254]` 的清單標題與摘要那一半（#1200 移交；標記員；審核員目前是空的一頁）；沿用 `BT/support/annotation_world.py` 的兩份世界；**改** #773 的 `IT/test_annotation_list_isolation.py`：`_questions` 加搜尋的幾種，`_reprs` 加新的物件，允許的欄位名單多三個；「五種不能搜尋的內容和不存在的詞逐字相同」「只差答案與切分的資料集搜尋相同」「備妥的字裡沒有不能搜尋的內容」（新表、回應、標頭、SQL 參數、紀錄檔）。**弄壞給它看**：分別讓 `search_entry` 多讀輸出欄位、拿掉「自己的名額」條件，測試都要失敗，記進 PR、不提交。`BT/lint/test_answer_isolation_paths.py` 的 `COLUMNS` 加 `search_text`、`ROWS` 加 `TaskRunItemText`，先看它點名沒有列的檔案；`critical-coverage.json` 的答案隔離加 `TK/repository/run_texts.py`、`TK/service/run_texts.py`、`TK/service/item_search.py`（`item_summary.py` 與 `item_texts.py` 已經在裡面）。`DOORS` 不必加：最後動作不含內容。`BT/lint/test_annotation_list_readers.py` 從入口跟著 import 走，要照樣通過，不加例外。驗證：以上兩輪；`node --test scripts/tests/check-critical-coverage.test.mjs`；「後端檢查」（`AGENTS.md` Hard Rule 5、6；等 3.4） [@backend-developer]
- [ ] 3.6 補齊的指令。`backend/app/scripts/fill_run_texts.py`：找出還打得開而字不齊的執行，一次執行一個交易，用 `RunTextWriter` 重寫；只印出執行的識別碼與筆數。先寫失敗的 `IT/test_fill_run_texts.py`：「沒有備妥的執行可以補回來」（以不寫字的舊寫法發布，再補）、齊的不動、中途失敗後再跑一次會補完、輸出與紀錄檔沒有任何 `CANARY-`。驗證：該檔兩輪；「後端檢查」（D6；R3；等 3.5） [@backend-developer]
- [ ] 3.7 大量資料。`IT/test_annotation_item_volume.py`：「搜尋的句數固定」、兩種資料庫都照順序讀文字那張表，PostgreSQL 有與沒有統計各一次。`scripts/measure-annotation-reads.mjs` 與 `scripts/tests/measure-annotation-reads.test.mjs` 加搜尋的幾種與一頁 100 筆 1 MB 的數字清單，`BT/support/annotation_volume.py` 直接寫資料表，所以要一起寫字與歷程事件。驗證：該檔兩輪；`node --test scripts/tests/measure-annotation-reads.test.mjs`（sd §花多少；等 3.6） [@backend-developer]

## 4. 不需要新契約的前端（和第 2、3 組可平行）

- [ ] 4.1 `FE/lib/use-search-text.ts`；任務列表的 `use-task-list-params.ts` 與帳號列表的 `use-user-list-params.ts` 改用它。先寫失敗的 `FE/lib/use-search-text.test.ts`：選字、長度的上限由頁面給、網址從外面變了、套用中的字隨其他條件一起寫；`use-task-list-params.test.tsx` 與 `use-user-list-params.test.tsx` **既有的測試一則都不改**（帳號列表現在沒有字數上限，維持沒有），各加一則「選字途中不寫進網址」；任務列表再加「任務列表的網址帶太長的關鍵字」（既有行為，先證明它現在就過）。hook 不讀網址（R4）。**Q6**：先各寫一則經真的外殼的測試——打字、停頓、網址改了之後，焦點與游標還在搜尋框，框裡結尾的空白還在；先看它在 `main` 上失敗，再照裁定修。驗證：以上與 `task-list-toolbar.test.tsx`、`user-list.test.tsx`；`git diff` 顯示那四個檔只有新增；「前端檢查」（D9；Q4、R4；spec `page-url-params`） [@frontend-developer]
- [ ] 4.2 `FE/components/ui/status-pill.tsx` 與展示頁的樣本，`AL/completion-status-pill.tsx` 改用它、外觀不變。先寫失敗的 `status-pill.test.tsx`、`FE/pages/dev-gallery/completeness.test.tsx` 與 `dev-gallery-page.test.tsx`（二十八個區塊、「Status Pill 區塊展示每一種色調」）。同一個 task 改 `design/system/components/status-pill.md` 的「程式實作」、`design/system/MASTER.md` 的對照表與 `design/system/screen-inventory.md`。驗證：以上與 `completion-status-pill.test.tsx`；`node scripts/check-component-reuse.mjs`（ui §元件樹；spec `component-gallery`） [@frontend-developer]
- [ ] 4.3 `FE/features/annotation/history-actions.ts`、`history-action-pill.tsx`、`last-activity.tsx` 與兩種語言的字；「無法裁決」放 `common` 的審核決策那一組。先寫失敗的 `history-actions.test.ts`：`[04-01-S110]`（文字同源；審核員在自己的清單上看到的由 #776 驗）；`history-action-pill.test.tsx`：`[04-01-S108]`、`[04-01-S109]`（以準備的顯示資料，含審核員查看的那一種）；`last-activity.test.tsx`：`[04-01-S94]`、`[04-01-S95]`。驗證：三個檔；「前端檢查」（ui §處理狀況；等 4.2） [@frontend-developer]
- [ ] 4.4 `AL/summary-cell.tsx`：三行截斷、實際超出才有「展開全文」、按了不進工作區、Enter 與空白鍵、最小寬度可以由外面給。先寫失敗的 `AL/summary-cell.test.tsx`（以假的高度驗出現與消失、名稱與 `aria-expanded`、當純文字畫）。真的版面由 6.3 驗。驗證：該檔（ui §文本摘要、W2） [@frontend-developer]
- [ ] 4.5 `FE/features/task-management/task-new/field-preview/list-title.ts` 加發言者前綴。先寫失敗的 `list-title-dialogue.test.tsx`：`[03-02-S271]`；`list-title.test.ts` 跑 `backend/tests/contracts/list_title_cases.json`（「預覽和標記清單的摘要相同」）。驗證：兩個檔與 `list-title-preview.test.tsx`（spec `task-creation`；等 2.1 的案例檔） [@frontend-developer]
- [ ] 4.6 發布等 300 秒。畫面那一半 #1200 已經做好（`use-publish-task.ts` 的 `PUBLICATION_TIMEOUT_MS`），只剩入口：`frontend/nginx.conf` 給 `/api/v1/tasks/{taskId}/task-publications` 一段設定，有 `proxy_read_timeout 300s`；#1258 也改這個路徑的大小，已經合併時**加在同一段**，一個路徑只能有一段（R6）。先改 `scripts/tests/nginx-task-limits.test.mjs`：它現在斷言這個路徑**沒有**特別的設定，改成有 300 秒；只有它與既有的三個（`tasks`、`task-guideline`、`task-dataset`）是 300 秒、它只對到一段設定、#1258 的大小（有的話）還在。驗證：該檔、既有的 `use-publish-task.test.tsx`；`bash scripts/check-security-headers.sh` 照它的說明通過（D10；Q1、R6） [@frontend-developer]

## 5. 契約（等第 2、3、4 組）

- [ ] 5.1 依實作校正 `docs/diagrams/architecture/backend-modules.mdx`（§04-01 標記清單的搜尋與處理狀況 拿掉「規劃中」、張數、發布那一節）與 `endpoint-authorization.mdx`；重新產生 `openapi.json` 與前端型別並確認與 `api-contract.md` 一致。驗證：`pnpm api:sync` 之後再跑一次沒有差異；`pnpm check:specs`；「後端檢查」；「前端檢查」 [@backend-developer]

**第一次審查在這裡**：後端、產生的用戶端與第 4 組。沒有阻斷的意見才做第 6 組。

## 6. 接上畫面

- [ ] 6.1 先改 `docs/diagrams/architecture/frontend-routes.mdx`（ui §常駐文件異動）。已經有、直接用的：`useRequestListFocus` 與 `TABLE_TARGET`（兩顆「清除篩選」）、`placeholderData` 的 `sameList`（換條件時舊的列已經留著）、`annotatorStatusFilter`、頁次超過時回第 1 頁。`FE/lib/annotation-address.ts`：`q` 去掉空白後超過 200 個字當作沒有、匯出狀態清單；`AL/use-annotation-list-params.ts`、`use-annotation-list.ts`：狀態、搜尋、清除、送時區、語言進快取鍵、只畫最後一次的結果；`AL/annotation-list-area.ts`：原來是空的或失敗時換成骨架。先寫失敗的 `annotation-address.test.ts`、`AL/use-annotation-list-params.test.tsx`、既有的 `AL/use-annotation-list.test.tsx`：「只畫最後一次的結果」「換條件時舊的列留著」、有搜尋才送時區、讀不到時區送 `UTC`。驗證：以上；`pnpm check:specs`（ui §畫面狀態） [@frontend-developer]
- [ ] 6.2 `AL/annotation-toolbar.tsx`、`annotation-columns.ts`、`annotation-table.tsx`、`annotation-table-skeleton.tsx`、`annotation-list-view.tsx`。先寫失敗的 `AL/annotation-table.test.tsx`：`[04-01-S57]`、`[04-01-S58]`、`[04-01-S100]`；`AL/annotation-toolbar.test.tsx`：`[04-01-S65]`、選項由狀態清單產生、挑任務與審核員沒有這一列；`AL/annotation-list-view.test.tsx`：`[04-01-S102]`、「切換語言後搜尋照新的字」「讀螢幕聽得到結果」、兩種空的。驗證：以上與 #773 的 `annotation-list-card.test.tsx`；「前端檢查」（ui §篩選列、§兩個新欄位；等 6.1） [@frontend-developer]
- [ ] 6.3 E2E。`e2e/annotation/annotation-list-search.spec.ts`：`[04-01-S22]` 剩下的一半（用篩選與搜尋的控制項；網址與工作區那一半由 #773、#1279 驗過）、`[04-01-S66]`、`[04-01-S67]`、`[04-01-S72]`、`[04-01-S73]`、`[04-01-S74]`、`[04-01-S224]`（兩種）、「打字不堆瀏覽紀錄」；`annotation-list.spec.ts` 加 `[04-01-S61]`、`[04-01-S62]`；`annotation-list-layout.spec.ts` 加 `[04-01-S33]` 剩下的一半（加上兩欄之後；四欄時由 #773 驗過）、`[04-01-S88]`、`[04-01-S89]`（兩種）、`[04-01-S90]`、`[04-01-S101]`、「摘要不會窄到一行一兩個字」，375、768、1024、1440 整頁不左右滑。資料由 `e2e/shared/task_db.py` 準備。驗證：三個檔 `--repeat-each=3` 通過（等 6.2） [@frontend-developer]
- [ ] 6.4 校正 `style-map.json` 的 selector，跑 `node scripts/compare-prototype-impl.mjs openspec/changes/annotator-list-view/style-map.json`；篩選列的「清除篩選」與 W1 到 W3 人工核對。驗證：輸出寫進 PR，兩張例外表以外沒有差異（ui §版面與控制項對照；Q5；等 6.3） [@frontend-developer]

## 7. 最後的量測與核對

- [ ] 7.1 以完成的程式、正式的映像檔再量一次：1.2 的發布經公開的入口（證明 300 秒的上限有用、同時的寫入沒有失敗）、`node scripts/measure-annotation-reads.mjs --compose docker-compose.yml` 與 `docker-compose.prod.yml`。驗證：全部在上限內，數字取代 sd §花多少 的試驗值並寫進 PR；超過就停下回報（D1；等第 6 組） [@backend-developer]
- [ ] 7.2 `CHANGELOG.md` 的 Unreleased 以英文加一條升版事項：先停舊的服務、要多久、中斷了再執行一次、退回舊程式要連同降版、搜尋回 `500` 時怎麼從紀錄檔找到那一次執行並跑 `fill_run_texts` 補上；`docs/development/workflow/local-development.mdx` 已有 #1327 的升版說明時只連過去，沒有就寫一段。驗證：照寫的指令在 Lite 層走一次，包含補齊的那一個，輸出寫進 PR；`pnpm check:specs`（design §Migration Plan） [@technical-writer]
- [ ] 7.3 併入最新的 `origin/main`：有新的 revision 就改接當時唯一的 head，`IT` 之外 `BT/integration/test_task_creation_migration.py` 的 `chain` 加一列，重跑兩個遷移測試檔兩輪；字典與 ER 的張數、欄數、限制數從現況重算，兩邊的決策紀錄都保留（P6）；`frontend/nginx.conf` 的 `task-publications` 仍只有一段，大小與 300 秒都在（R6）。驗證：`node --test scripts/tests/nginx-*.test.mjs`；`uv run alembic heads` 只有一個；`pnpm check:er && pnpm check:specs` [@dba]
- [ ] 7.4 最後核對：下方 61 條與 03-02-S254 各有一則主責測試，`scenario-ledger.json` 結清本單的列，S109、S110 審核員那一半改指 #776，S92、S95、S111 沒有用真的送出驗時在 #1317 留言；MODIFIED 的需求和主規格逐條比對，只差本單改的字。驗證：`pnpm check:scenarios --page 04-01,03-02` 沒有本單的項目；`pnpm exec openspec validate annotator-list-view --strict`；CI 全綠 [@backend-developer]

## 對照：每一條的主責測試

| 驗收標準（04-01）                                                      | 主責                                                                              | task |
| :--------------------------------------------------------------------- | :-------------------------------------------------------------------------------- | :--- |
| S75、S76、S77、S78、S79、S80、S81、S82、S83、S84、S85、S86、S114、S194 | `IT/test_annotation_item_summaries.py`                                            | 3.1  |
| S91、S92、S93、S105、S106、S107、S111、S112                            | `IT/test_annotation_item_activity.py`                                             | 3.2  |
| S68、S69、S70、S71、S87、S103、S104、S115、S223                        | `IT/test_annotation_item_search.py`                                               | 3.4  |
| S36、S63、S64                                                          | `IT/test_annotation_items.py`                                                     | 3.5  |
| S35、S195                                                              | `IT/test_annotation_item_isolation.py`                                            | 3.5  |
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

- #776：`RunTextRepository.matching` 換「哪些是我的」條件；`SummaryCell` 的最小寬度可以改；S110 剩下的一半
- #1317：本單先合併時，以真的儲存與送出重跑 S92、S95、S111
