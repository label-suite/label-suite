# Tasks

依據：行為看 `specs/`，選擇看 [design.md](./design.md)（下稱 D），做法看 [system-design.md](./system-design.md)（下稱 sd）。

一位後端開發者從頭做到尾，照編號；1.2 是 `[@dba]` 的角色，也由他做。**#1319 合併之後才開始。** 以路徑 `git add`，不用 `git stash`。每個 task 的檢查通過就提交一次。

共同約定：

- **路徑**：`TK/` 是 `backend/app/modules/task/`，`BT/` 是 `backend/tests/`，`IT/` 是 `backend/tests/integration/task/`
- **TDD**：先寫失敗的測試，確認紅燈是因為行為還沒做，再實作。同一個 task 交付測試與實作；每次提交之後分支上沒有紅的測試
- **兩輪**：`cd backend && uv run pytest -n 2 <檔案>` 與 `cd backend && TEST_DATABASE_URL=postgresql+asyncpg://... uv run pytest -n 2 <檔案>`（本機 `docker run postgres:16`，用自己的埠），PostgreSQL 那一輪 0 skipped
- **後端檢查**：`cd backend && uv run ruff check . && uv run ruff format --check . && uv run mypy --strict app tests/support && uv run lint-imports && uv run pytest -m lint -p no:xdist tests/lint && uv run pytest tests/unit/test_size_limits.py`
- **契約零差異**：`pnpm api:sync` 之後 `git status --porcelain -- backend/openapi.json docs/diagrams/architecture/api.openapi.json frontend/src/api/generated` 沒有輸出
- **完整的測試只在 CI 跑**。本機只跑 task 列出的檔案
- 沒有驗收標準列，測試標題只寫 Scenario 名稱。公開的文字（commit、PR、文件）只寫讀取變快

## 1. 存下位置

- [ ] 1.1 併入最新的 `origin/main`，核對後把結果寫進 issue #1483：(1) **#1319 已在裡面，沒有就停下**；(2) `write_record`、`add_slots`、`next_unsubmitted` 還是 sd 說的樣子，`annotation-submission` 的 delta 和主規格逐條比，只差本單改的字；(3) `cd backend && uv run alembic heads` 只有一個，記下它；(4) **#1258 有沒有合併**：有的話，它的排除與作廢由 1.3 維護位置；沒有的話，在它的 issue 留言寫明要維護；(5) `rg "TaskAnnotationAssignment|task_annotation_assignment" backend e2e scripts` 有沒有 sd 沒列到的寫入。和規劃不同就停下回報。驗證：`pnpm exec openspec validate next-item-position --strict` [@backend-developer]
- [ ] 1.2 欄位與 migration：`TK/models/assignments.py` 加 `open_position` 與部分索引 `ix_task_annotation_assignment_open`，類別說明寫出誰在什麼時候寫；`backend/alembic/versions/` 一個新的 revision，`down_revision` 是 1.1 記下的 head，照 sd §資料模型異動、§升版時補值：加欄位、補值、再建索引，補值只看目前的 `status`，SQLite 先有一句寫入開啟交易，不用 batch、不重建表。先寫失敗的 `BT/integration/test_open_position_migration.py`：「有資料時升版、降版再升版」（sd §升版時補值 的每一種各一列，含已送出後作廢並改派與四種已排除的，直接寫進資料庫，不等 #1258）、「降版之後資料變了再升版」「名額的升降版中斷後可以重跑」。把規則改成看 `submitted_at` 時要紅，試過、不提交。依實作校正資料表字典與 ER：這一欄標記已落地與 revision、總數照合併後的重算。驗證：該檔與 `BT/integration/test_migrations.py`、`BT/unit/test_check_constraints_match_migrations.py` 兩輪；`uv run alembic heads` 只有一個；`pnpm check:er && pnpm check:specs`；每一種既有的 `BT/integration/test_*migration*.py` 不改斷言；「後端檢查」（D1；等 1.1） [@dba]
- [ ] 1.3 每一個寫入的地方：`TK/repository/publications.py` 的 `add_slots` 收清單位置，和 `add_items` 同一份順序，呼叫它的 `TK/service/publication.py` 一起改；`TK/repository/annotation_writes.py` 的 `write_record` 在第一次送出時清空，`updated_at` 寫回原值。測試的準備資料一起改：`BT/support/` 的 `annotation_writes.py`、`trial_rounds.py`、`review_floor.py`、`annotation_work.py`、`iaa_answers.py`、`iaa_volume.py`、`history.py`、`closing.py`、`annotation_volume.py`、`large_records.py`，與 `e2e/shared/task_db.py` 的送出、排除與搬移。1.1 記下 #1258 已合併時，它的排除清空位置、作廢已送出的寫回去，也在這裡做。先寫失敗的 `IT/test_open_positions.py`：「位置跟著每一次寫入」，以新的 `BT/support/open_positions.py` 的 `assert_open_positions` 比對資料庫裡每一個名額；`BT/support` 的每一種準備資料各比對一次。驗證：該檔、`IT/test_task_publication*.py`、`test_annotation_writes*.py`、`test_annotator_work_release*.py` 兩輪；`pnpm --filter e2e test:static`；「後端檢查」；既有的斷言一條都不改（sd §存什麼；等 1.2） [@backend-developer]

## 2. 用它來找

- [ ] 2.1 找下一筆：`TK/repository/annotator_share.py` 的 `next_unsubmitted` 改走 `open_position`，三欄一起比較，說明寫出為什麼不能拆成分開的條件；同檔其他讀取不改。先寫失敗的 `IT/test_next_item_volume.py`：「清單變長時做的事不變多」（200 與 20,000 筆；PostgreSQL 三種統計狀態，以 `EXPLAIN (ANALYZE)` 數走過的列，做法同 `IT/test_review_assignment_statistics.py`；SQLite 看查詢計畫走新的索引）、找到的和逐筆找的相同。驗證：該檔、`IT/test_annotation_writes.py`、`test_annotation_writes_volume.py` 兩輪；把條件拆開時 PostgreSQL 的「舊的統計」會紅，試過、不提交；「後端檢查」（D2；等 1.3） [@backend-developer]
- [ ] 2.2 `scripts/measure-annotation-reads.mjs` 的找下一筆上限改成 0.1 秒，`BT/support/volume_cases.py`、`annotation_volume.py` 加一種「200,000 筆、每筆 3 人、50 位成員」，量剛發布與只剩最後一筆兩種。先在 `scripts/tests/measure-annotation-reads.test.mjs` 寫失敗的判斷。驗證：`node --test scripts/tests/measure-annotation-reads.test.mjs`；`BT/support` 的改動以「後端檢查」（等 2.1） [@backend-developer]
- [ ] 2.3 **量**，主機閒置時才量（平均負載高於核心數的一半就不量）。(1) `submit` 與新的那一種，兩種資料庫各三次、取最高，都在 0.1 秒內；(2) 有 600,000 個名額時 migration 升與降的時間；(3) 發布 200,000 筆的時間，改之前與之後各三次。數字寫進 sd §找下一筆 與 PR。**(1) 任何一次超過、或 (3) 超過發布現有的上限，就停下回報**，不自己加索引或放寬。驗證：腳本結束碼 0，貼出輸出（等 2.2） [@backend-developer]
- [ ] 2.4 依實作校正 `docs/diagrams/architecture/backend-modules.mdx` 的 §04-02 儲存草稿與送出，把「找下一筆還沒送出的（規劃中）」併進去；`TK/service/annotation_writes.py` 開頭「要一秒以上」的說明一起改。重新產生 `openapi.json` 與前端型別並確認沒有差異。驗證：`pnpm check:specs`；契約零差異；「後端檢查」（等 2.3） [@backend-developer]

## 3. 審查與最後核對

- [ ] 3.1 併入最新的 `origin/main`，migration 仍只有一個 head。本機執行並回報摘要：「後端檢查」、契約零差異、`pnpm test:scripts`、`pnpm check:specs`、`pnpm check:er`、`pnpm exec openspec validate next-item-position --strict`；`git diff --name-only origin/main...HEAD` 沒有 `docs/specs/`、`design/prototype/`、`design/system/tokens/` 與 `frontend/`。推上 PR，CI 每一個 job 都 `success`（`backend-postgres` 0 skipped，E2E 全部），回報連結；有偶發失敗要查出原因 [@backend-developer]
- [ ] 3.2 主 session 以 `codex exec` 審查，特別看：漏了哪一個寫入的地方、三欄比較有沒有被拆開、migration 中斷之後、準備資料以外的測試有沒有被改。Critical 與 High 修好、重審。驗證：PR 上有審查留言，沒有未解決的 Critical 或 High [@backend-developer]

## Workflow follow-up

- `acceptance-verifier`：沒有影響規格交付，覆蓋表寫不適用並附原因；逐項對 issue 的「預期調整」與兩份 delta 的 Scenario，貼量測的輸出。`scenario-ledger.json` 與模組索引不改
- `ops` 在接手的 issue 加移交清單：#1258（還沒合併時）排除在同一個交易清空 `open_position`，讓已送出的作廢時寫回清單位置，重新指派不動它，以 `assert_open_positions` 證明，並重接 migration。另外提醒它：已送出的作廢之後，原本的審核單位還在，接手的人第一次送出時 `ReviewHandOutRepository.add` 會因為同一個名額已經有單位而失敗，那條路要一起處理；#1350、#1259 的排除同上
