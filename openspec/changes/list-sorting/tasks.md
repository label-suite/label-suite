# Tasks

依據：行為看 `specs/list-sorting/spec.md`，做法看 [design.md](./design.md)（下稱 D）與 [system-design.md](./system-design.md)（下稱 sd），共用的參數看 [api-contract.md](./api-contract.md)，裁定看 [clarification.md](./clarification.md)。

一位後端，依編號順序做。每個 task 通過檢查就提交一次。

共同約定：

- **路徑**：`CORE/` 是 `backend/app/core/`，`BT/` 是 `backend/tests/`
- **TDD**：先寫失敗的測試，確認紅燈是因為行為還沒做，再實作。同一個 task 交付測試與實作
- **期望的順序逐列寫在測試裡**，不得用被測的程式算出來。規格頁的例子不標 `[NN-NN-S<n>]`（D6）
- **兩輪**：碰資料庫的測試跑 `cd backend && uv run pytest <檔案>` 與 `cd backend && TEST_DATABASE_URL=postgresql+asyncpg://... uv run pytest <檔案>`（本機 `docker run postgres:16`），PostgreSQL 那一輪 0 skipped
- **後端檢查**：`cd backend && uv run ruff check . && uv run ruff format --check . && uv run mypy --strict app tests/support && uv run lint-imports && uv run pytest -m lint -p no:xdist tests/lint && uv run pytest tests/unit/test_size_limits.py`
- 不加套件、不加 migration、不改任何既有列表。`CORE/` 不 import 任何業務模組，也不連外
- 程式與註解用英文；`NOTICE` 與資料旁邊的聲明裡，授權規定的中文字面照原文
- 全部的測試由 PR 的 CI 證明，本機只跑 task 列出的

## 1. 筆劃資料與授權

- [x] 1.1 產生資料的腳本 `scripts/build-han-strokes.py`，只用標準函式庫：收 `Properties.zip`、`MapingTables.zip`、`Unihan.zip` 三個檔案，核對 D7 的 SHA-256，不對就停、不寫檔；全字庫優先、Unihan 補缺；**只收漢字與「〇」**，私人使用區、標點、全形英數、部首，以及正規化之後會變成別的字的都不收（D3）；同筆劃依字碼排；檔頭記兩份來源的名稱、版本與日期；`--check` 只比對、不寫檔；錯誤以非 0 結束並說明是哪一個檔。它不下載任何東西，說明寫出三個下載網址。先寫失敗的 `BT/unit/test_build_han_strokes.py`：在暫存目錄做三個很小的來源檔，預期雜湊由參數或函式引數給，比對整份產出；兩份筆劃不同時用全字庫的；標點、私人使用區、部首不在裡面；雜湊不對、缺檔、格式不對；`--check` 相同與不同；跑兩次位元組相同。驗證：該檔；`cd backend && uv run ruff check --config pyproject.toml ../scripts/build-han-strokes.py`；「後端檢查」（D7、D8；sd §筆劃資料） [@backend-developer]
- [x] 1.2 資料檔進 repo：`backend/.gitignore` 的 `data/` 改成 `/data/`，確認 `git check-ignore` 不再擋 `CORE/data/` 而仍擋 `backend/data/`；以真的來源檔產生 `CORE/data/han_strokes.tsv` 並以 `--check` 核對。官網已經換版、雜湊對不上時**停下來回報**，不自己換版本。先寫失敗的 `BT/unit/test_han_strokes.py`：檔案的 SHA-256、檔頭的來源與版本、筆劃數遞增且同筆劃依字碼、沒有重複的字、U+4E00 到 U+9FFF 沒有缺、「丁王林陳郭蔡」是 2、4、8、11、11、15、「。」與「、」不在裡面、總字數寫定。sd 寫的各來源字數和腳本的結果不同時，以腳本為準並在 sd 更正。驗證：該檔；`git status` 看得到資料檔；`--check` 的輸出寫進 PR（D7、D8；等 1.1） [@backend-developer]
- [x] 1.3 授權聲明：`NOTICE` 加全字庫與 Unihan 兩段；`CORE/data/HAN_STROKES_LICENSES.txt` 放同樣的聲明與 Unicode License v3 全文。全字庫的字面逐字照「政府資料開放授權條款－第1版」附件的顯名聲明，填提供機關、年份、名稱、版本 20261028 與授權網址；兩份授權都從官網原文抄，不憑記憶寫。`scripts/ci-changed-paths.mjs` 的後端群組加 `NOTICE` 與 `scripts/build-han-strokes.py`，並改 `scripts/tests/ci-changed-paths.test.mjs`、`scripts/tests/ci-backend-inputs.test.mjs`。先寫失敗的 `BT/unit/test_han_strokes_licenses.py`：檢查放在一個收三段文字的函式裡，真的檔案通過；拿掉 `NOTICE` 的那一段、拿掉 Unicode 全文、改掉一處的版本、改掉提供機關時各失敗並說出是哪一處。驗證：該檔；`node --test scripts/tests/ci-changed-paths.test.mjs scripts/tests/ci-backend-inputs.test.mjs`；「後端檢查」（spec「筆劃資料可以追到來源並附授權聲明」；等 1.2） [@backend-developer]

## 2. 名稱與樣本 ID 的順序

- [x] 2.1 `CORE/text_order.py`：`text_key`、`sample_id_key` 與 `exact_key`（原字照字碼，只給同分的最後用），各回自己的型別，型別上不能和一般字串混用；三個都是一個可以存進資料庫、逐字元比較的字串，`sample_id_key` 也是，不是一組值；筆劃檔第一次用到才讀、每個行程一次，讀不到就失敗、不退回別的順序。先寫失敗的 `BT/unit/test_text_order.py`：spec「名稱依數字、英文、筆劃的順序」「漢字依台灣的筆劃排」「樣本 ID 的數字照大小排」的每一個 Scenario，每組順序打亂多次都相同；另加組合字元與預組字元同分、`ø` 在 `z` 之後、`①` 等於 `1`、其他文字的數字算其他文字、簡體依自己的筆劃、表裡沒有的漢字在最後、空字串與只有零寬字元、5,000 位的數字；`exact_key` 分得出 `Alpha` 與 `alpha`、`7` 與 `007`；結果不含代理字元與 U+0000；多個執行緒同時第一次使用時只讀一次。不抄原型的 `compareNames`：以全形數字的三個值證明沒有它的前後矛盾。驗證：該檔；把漢字的判斷改成只看來源的筆劃時，標點那一則會紅（試過、不提交）；「後端檢查」（D3；sd §名稱的規則；等 1.2） [@backend-developer]

## 3. 共用的排序

- [x] 3.1 `CORE/list_sorting.py` 的 `SortColumn`（可以選的欄位，方向由 `sort` 決定）、`SortKey`（同分的一項，方向寫死）與 `ListSorting`：sd §比較的順序 的六項；建立時比對名單與欄位的兩個方向；`sort` 不改動傳入的列，超過 5,000 列時自己在執行緒裡排（D1）；NaN 是程式錯誤（D4）。`value` 回一般字串時由 mypy 擋下。先寫失敗的 `BT/unit/test_list_sorting.py`：spec「沒有值的列在兩個方向都排最後」「同分時的先後固定，只看得到的內容決定」與「名單與能排的欄位對不上」的 Scenario；固定在前的列沒有值時仍在前；同分的欄位各有方向、不隨選的方向改變、沒有值在後；看得出不同的兩列換了識別碼先後也不變；名單以外的值是 `ValueError`；每一組輸入打亂多次結果相同；資料不變時切頁合起來不重複也不漏。型別的那一條放在 `BT/support/` 的一個小檔，用 `# type: ignore` 標出預期的錯誤，標記變成多餘時 `mypy --strict` 就會失敗。驗證：該檔；「後端檢查」（D4；sd §分層與類別；等 2.1） [@backend-developer]
- [x] 3.2 同檔的 `SqlKey` 與 `sql_order(key, ties, row_id)`：主要與同分的每一項都是 `SqlKey`（欄位、是否由大到小），沒有值一律在後，最後是識別碼由小到大；只放行 `UtcDateTime`、日期、整數與識別碼的型別（D2），每一種都在 `BT/integration/test_list_sorting.py` 以真的資料在兩種資料庫上比過順序。先在 `BT/unit/test_list_sorting.py` 加失敗的測試：文字、JSON、型別不明的運算式放在主要或同分的欄位都是 `TypeError`；`UtcDateTime` 與 `CASE` 的名次可以，一般的 `DateTime`、`Time`、小數與時長不行；兩種資料庫編出來的 SQL 都寫明沒有值在後。超過 400 行時把它移到 `CORE/list_sorting_sql.py`。驗證：該檔；「後端檢查」（D2；等 3.1） [@backend-developer]

## 4. 在兩種資料庫上證明

- [x] 4.1 新檔 `BT/integration/test_list_sorting.py`：測試專用的表（名稱、可以沒有值的時間、數字、另一個可以沒有值的日期、一個標明測試集的隱藏欄位）與測試專用的列表路由，照 `BT/probe.py` 掛在 `create_app` 的 app 上，走 sd §讀取的步驟 的四步。涵蓋 spec「排序只收那張列表列出的欄位與方向」前兩個 Scenario、「看得出不同的列不由識別碼決定」「換頁不重複也不漏掉」「只有測試集不同的資料順序相同」，與「兩種資料庫的順序相同」的三個 Scenario。另外斷言：查詢的句數不隨頁次改變；超過總數的 `offset` 回空的 `items`；`sql_order` 的結果逐列等於 `ListSorting` 的，主要與同分的欄位各走兩個方向、都有空值；同一時間、沒有值與識別碼三層都走到；產品的路由清單沒有測試的那一條。驗證：該檔兩輪，比的是同一份寫定的順序；拿掉 `NULLS LAST` 或最後的識別碼時會紅（試過、不提交）；「後端檢查」（D5、D6；等 3.2） [@backend-developer]
- [x] 4.2 同一刻的資料：`BT/integration/test_list_sorting.py` 加 spec「處理期間資料被改動」，三種各一則。用 `BT/support/pause.py` 停在第 1 步之後、第 4 步之前，由**另一條連線**新增、改名或刪除並提交，再放行；斷言這一頁的列、名稱、順序與總數都是改動之前的，下一次請求才是新的。該檔超過 400 行時放 `BT/integration/test_list_sorting_snapshot.py`。驗證：兩輪；把測試路由的 `read_snapshot` 拿掉時，改名與刪除兩則會紅（試過、不提交）；新增那一則不會，因為先後與總數都來自第 1 步那一次讀取；「後端檢查」（D5；等 4.1） [@backend-developer]
- [x] 4.3 超過 100 位成員：新檔 `BT/integration/task/test_member_name_sorting.py`，**只加測試，不改 `backend/app/modules/`**。一個任務放 250 位成員，以 `task` 的 `member_directory.accounts` 讀全部姓名、用 `ListSorting` 依姓名排、切第 3 頁；斷言等於寫定的第 201 到 250 位、讀姓名恰好 3 句，讀第 1 頁也是 3 句；101 位是 2 句、沒有人是 0 句；直接交 101 個給帳號模組的 `member_accounts` 仍是 `ValueError`。驗證：兩輪；「後端檢查」（D5；spec「超過一百位成員也依全部的姓名排」；等 3.1） [@backend-developer]
- [x] 4.4 量一次並確認映像：在暫存目錄寫拋棄式的程式，不提交，用正式的 `ListSorting` 與完整的排序鍵（主要的名稱加四個同分欄位、`exact_key` 與識別碼）。**5,000 列直接在事件迴圈上排，5 次裡任何一次讓其他工作停超過 100 毫秒就停下來回報**；停頓以同時跑一個每 1 毫秒醒來的工作、記最長間隔來量。200,000 列在執行緒排，時間、停頓與記憶體**只記錄**，不是停止條件（#1258 有自己存的欄位）。量的時候 1 分鐘平均負載不得超過核心數，並寫下來；把數字寫進 sd §比較 之後。`docker build backend` 之後在映像裡查「陳」是 11 劃，並確認 `HAN_STROKES_LICENSES.txt` 在裡面。驗證：數字與兩個指令的輸出寫進 issue #1370（D1、D8；等 4.1） [@backend-developer]

## 5. 文件與收尾

- [x] 5.1 `docs/diagrams/architecture/backend-modules.mdx`：§`core/` 各模組 加 `list_sorting.py`、`text_order.py` 兩列（含資料檔、怎麼換版本）；§新增業務模組的檢查清單 加一項：可以排序的列表用 `ListSorting`、文字不在資料庫排、看得到的每一欄都列進同分並寫進自己的契約、讀完全部姓名用 `member_directory.accounts`、快照裡只排 5,000 列以內；§決策紀錄 加一列。只加這幾處，寫法照 `openspec/config.yaml` 的四條。驗證：`pnpm check:specs`（等 4.4） [@backend-developer]
- [x] 5.2 收尾：併入 `origin/main`；重新產生 `openapi.json` 與前端型別並確認與 `api-contract.md` 一致（`pnpm api:sync` 之後預期沒有差異）；跑本單全部的測試兩輪、「後端檢查」，以及三張既有列表的測試 `BT/integration/task/test_task_list_paging.py`、`BT/integration/task/test_task_member_overview.py`、`BT/integration/account/test_user_list.py`、`BT/integration/account/test_user_list_deleted.py`，都不改就過；`git diff origin/main --stat -- backend/app/modules` 沒有輸出；`pnpm exec openspec validate list-sorting --strict`。驗證：以上都通過，工作區乾淨 [@backend-developer]

## 哪些檔案和別張單共用

`docs/diagrams/architecture/backend-modules.mdx`、`NOTICE`、`backend/.gitignore`、`scripts/ci-changed-paths.mjs` 與它的兩支測試。只加自己的幾行。`backend/app/core/` 只新增檔案。
