# Tasks

依據：行為看 `specs/`，做法看 [design.md](./design.md)（下稱 D）與 [system-design.md](./system-design.md)（下稱 sd），欄位看 [api-contract.md](./api-contract.md)，畫面看 [ui-design.md](./ui-design.md)（下稱 ui），裁定看 [clarification.md](./clarification.md)。

## 怎麼分工

| 線     | 群組       | 只改這些                                                                                                                                                                                                                                                                                                                                    | 什麼時候開始                                                                |
| :----- | :--------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :-------------------------------------------------------------------------- |
|        | 1          | 核對與試驗；只留 1.2 的 `frontend-routes.mdx`                                                                                                                                                                                                                                                                                               | 1.3、1.4 已做完。1.1、1.2 等 #1279、#1159（含它要等的 #1200）與 #774 都合併 |
| 後端   | 2、3、4    | `backend/`、`docs/`（`frontend-routes.mdx` 除外）、`scripts/`、`critical-coverage.json`、`CHANGELOG.md`、`frontend/src/api/generated/`                                                                                                                                                                                                      | 群組 1 之後，依序                                                           |
| 前端甲 | 5、8       | `frontend/src/components/answer-controls/`、`frontend/src/features/task-management/`、語言檔 `answerControls` 與 `taskNew`、`frontend/src/lib/i18n/index.ts` 與它的測試、`scripts/check-component-reuse.mjs`、`design/system/design-gaps.md` 的一行、`e2e/task-management/`、`e2e/annotation/annotation-answering-{controls,spans}.spec.ts` | 群組 5 在群組 1 之後；群組 8 在關卡 6.1 之後                                |
|        | 6          | 關卡，不改功能                                                                                                                                                                                                                                                                                                                              | 2 到 5 都完成之後                                                           |
| 前端乙 | 7、9、10.1 | `AW/`、`frontend/src/app/annotation-workspace-page.answering.test.tsx`、語言檔 `annotationWorkspace`、`frontend-routes.mdx`、`e2e/shared/`、其他 `e2e/annotation/`                                                                                                                                                                          | 見[§怎麼提早做完](#怎麼提早做完)                                            |
| 前端   | 10.2 到 11 | 同上兩列；`critical-coverage.json` 的前端清單、本 change 的 `style-map.json` 與 `ui-design.md` 的數值歸前端乙                                                                                                                                                                                                                               | 關卡 6.1 與群組 8、9 之後                                                   |
|        | 12         | 不改功能，只檢查                                                                                                                                                                                                                                                                                                                            | 全部完成後                                                                  |

一個 worktree，最多一位後端、兩位前端。2.2 是 `[@dba]`，算在後端那一位的時間裡。只有一位前端時，照群組的順序做。三個人各自以路徑 `git add`，不同時提交。每個群組一次做完、檢查通過就提交；**群組 5 與 8 例外：每個 task 的檢查通過就各自提交**，壞了可以退回那一個。

### 怎麼提早做完

每個檔案只屬於上表的一個人；要動別人的檔案就請他改。

| 什麼時候              | 後端                | 前端甲                      | 前端乙                                                                             |
| :-------------------- | :------------------ | :-------------------------- | :--------------------------------------------------------------------------------- |
| 群組 1 之後，關卡之前 | 2.1 → 2.2 → … → 4.4 | 5.1 → 5.2 → 5.3 → 5.4 → 5.5 | 9.1；7.1（等 2.1 的案例檔）；7.2、7.3（等 5.2）；10.1 的建立資料（預填讀回等 3.4） |
| 關卡 6.1 之後         | 修審查的問題        | 8.1 → … → 8.6               | 9.2；9.3（等 8.5）；9.4（等 9.3）                                                  |
| 8、9 都完成           | —                   | 10.2 → 10.3                 | 10.4 → 10.5 → 10.6                                                                 |
| 最後                  | 12                  | —                           | 11                                                                                 |

- **7.1 到 7.3、9.1 與 10.1 可以在關卡之前照契約寫**：它們不碰關卡要看的後端、新增任務與共用控制項，9.1 沒有給新的 prop 時和現在相同。關卡一樣審得到它們；改掉的部分由寫的人跟著改。9.2 要等關卡，因為它用搬好的控制項
- 後端的 client（3.3、3.4）還沒有時，前端乙照 `api-contract.md` 寫自己的型別 `AW/answering/answering-data.ts`；9.4 換成產生的型別並刪掉它，由型別檢查證明相符
- `critical-coverage.json` 由後端改到關卡為止；7.3 的兩個檔案留到 9.4 才加進前端清單
- 10.2 到 10.6 各是自己的檔案，兩位可以同時寫；各用自己的埠，寄信的替身只有一個，E2E 輪流跑
- 「前端檢查」紅在別人的檔案時不要改它，等他提交再跑一次。提交以路徑 `git add`，一次一個人，不用 `git stash`

共同約定：

- **路徑**：`TK/` 是 `backend/app/modules/task/`，`DS/` 是 `backend/app/modules/dataset/`，`BT/` 是 `backend/tests/`，`AC/` 是 `frontend/src/components/answer-controls/`，`AW/` 是 `frontend/src/features/annotation/annotation-workspace/`，`LC/` 是 `frontend/src/features/task-management/task-new/label-config/`，`PV/` 是 `LC/preview/`。語言檔在 `frontend/src/lib/i18n/locales/{zh-TW,en}/`，字面照 ui §字面
- **前面的單**：#1279 的名稱已對過程式（`b6da58b72`，已併進本分支），#1200 對過它的分支（`b3c9d8b08`）；#1159 對過程式（`4e9acd575`）；三張都已併進本分支。#774 先合併，對過它的分支（`31ebd03fc`）。合併之後只看後來的差別
- **TDD**：先寫失敗的測試，確認紅燈是因為行為還沒做，再實作。同一個 task 交付測試與實作
- **編號**：寫在測試標題的開頭（`[04-02-S<n>]`），一個編號只由一個 task 的一則測試主責，見最後的對照表。補充的測試只寫 Scenario 名稱
- **兩輪**：同一組後端測試跑 `cd backend && uv run pytest <檔案>` 與 `cd backend && TEST_DATABASE_URL=postgresql+asyncpg://... uv run pytest <檔案>`（本機 `docker run postgres:16`），PostgreSQL 那一輪 0 skipped
- **後端檢查**：`cd backend && uv run ruff check . && uv run ruff format --check . && uv run mypy --strict app tests/support && uv run lint-imports && uv run pytest -m lint -p no:xdist tests/lint && uv run pytest tests/unit/test_size_limits.py`
- **前端檢查**：`pnpm --filter frontend lint && pnpm --filter frontend typecheck && pnpm --filter frontend build`
- **跑指定的前端測試**：`cd frontend && pnpm exec vitest run <檔案>`。`pnpm --filter frontend test -- <檔案>` 會忽略檔名、跑完全部
- **E2E 用自己的埠**：`E2E_BASE_URL=http://localhost:5281 E2E_API_URL=http://localhost:8281 pnpm --filter e2e exec playwright test <檔案>`，先確認沒有人用。寄信的替身固定在 4319，別的 worktree 正在跑 E2E 時等它結束
- **重新產生契約**：`pnpm api:sync`，再逐欄和 `api-contract.md` 核對
- 本機只跑 task 列出的檔案，全部的測試由 PR 的 CI 證明（12.2）。提交後分支上沒有紅的測試
- 假資料要一眼看得出是假的，記號用 `CANARY-` 開頭。不在 worktree 建置文件站，文件只跑 `pnpm check:specs`

## 1. 認領時核對與先試的

- [x] 1.1 併入 `origin/main`，把「相同／不同／沒有」寫進 issue #778。規劃時已逐項對過 #1279（`b6da58b72`）、#1200（`b3c9d8b08`）與規格 04-02 的 75 列、Q66 到 Q71、Q74，所以先看 `git diff` 從那兩個提交到 `main` 有沒有改到下面的東西。**#1279**：`TK/service/item_texts.py` 的 `content(columns, item_id)`、`TK/service/annotation_workspace.py` 的 `open` 與 `item`（文字在快照之後以 `item_fields` 做）、`TK/service/annotation_tasks.py` 的 `frozen_settings`、`AnnotationTaskRow.dataset_version_id`、`DS/service/public_values.py` 的 `NumberText`、`BT/support/annotation_world.py`、`fixed_items.py`、`annotation_workspace.py`、`BT/lint/test_answer_isolation_paths.py` 的 `COLUMNS`、`BT/lint/test_annotation_list_readers.py` 的 `DATASET_DOOR`。**#1200**：`build_config_payload` 的三個呼叫（`settings_update.py` 兩處、`dataset_update.py` 的 `_after`）、`DS/prepared_import.py` 的 `_FileReading`、`DS/repository/drafts.py` 的 `_COPIED_BATCH_COLUMNS` 與 `set_classification`、`DS/repository/public_contents.py` 的 `public_pages`。**#1382**：§序列標註 第 17 條與 S95、S104 的字，合併後對 D9、ui §用手指圈選 與 `specs/`。**#1159 要從頭對**：`OutputSettingsCatalog.keep_always_on(output_configs)`、`outputCounts`、`planPrefill` 的 `completeColumns`、`ColumnProfile.empty_list_count`。**#774**：migration `b4e8d1c60a27`、字典的五種形狀（以它的文字為準）、`BT/support/output_entries.py`。後端已對過（`192de599a`），差別都寫進 2.2 到 4.4；合併之後再看一次後來的提交。#1279、#1159、#1200、#774 有一張沒合併，或行為不同就停下回報；只有名稱不同時先改本文件。驗證：核對表在 #778；`pnpm check:specs`、`pnpm check:er`、`pnpm exec openspec validate annotation-answering --strict` 通過，而且沒有「Archive would refuse」 [@backend-developer]

  **結果**（2026-12-24）：後端與前端都對過程式，差別已寫進 2.2 到 4.4。#1279、#1159、#774 那時都還沒合併，只是先併進本分支；合併之後再看一次後來的提交（12.1）。

- [x] 1.2 核對前端，補進同一則核對表。**#1159 要從頭對**：`LC/text-positions.ts`（`textLength`、`positionToIndex`、`indexToPosition`）是不是純函式、`PV/regression-slider.tsx` 的停點、`PV/span-text.tsx` 的 `offsetIn`、`PV/preview-source.ts` 的 `textAt`。**#1279** 規劃時已對過，只看後來的差別：`AW/question-card.tsx` 的 `QuestionArea`、`workspace-model.ts` 的 `QuestionState`、`workspace-screen.ts` 的 `foldQuestion` 與 `foldScreen`、`workspace-reads.ts`、`e2e/shared/annotation-workspace-page.ts`、`e2e/annotation/annotation-workspace-open.spec.ts` 的 S01。`PV/` 現在有哪些檔案，對 ui §搬到共用處的東西 的表。照 ui §常駐文件異動 先改 `docs/diagrams/architecture/frontend-routes.mdx`，標為規劃中。跑 `node scripts/compare-prototype-impl.mjs openspec/changes/annotation-answering/style-map.json --prototype-only`，量到不同時校正 `style-map.json` 與 `ui-design.md`。驗證：結束碼 0，輸出補進核對表；`pnpm check:specs` [@frontend-developer]
- [x] 1.3 **先試手指圈選**（D9）。用一段不提交的程式，把新增任務的原文接上選取改變的事件，以 Playwright 的裝置模擬（一種 iOS、一種 Android）與瀏覽器的手機模式：長按選字、拖兩端的把手、選字後直接點標籤、先點類型再選字。記下每一步的事件順序、最後一次選取改變到停住的時間、0.8 秒會不會在調整途中就算完成。手邊有真的手機就再試一次。驗證：結果寫進核對表，`git status --short` 沒有留下程式。**0.8 秒不可行，或兩種順序有一種做不到，停下回報**；沒有真的手機就寫明，留給 `acceptance.md` 的「沒有查到的」 [@frontend-developer]

  今晚就做得了，不等合併，在本 worktree 做：
  1. 在 `PV/span-text.tsx` 暫時對 `document` 掛 `touchstart`、`touchmove`、`touchend`、`touchcancel`、`pointerup`、`contextmenu`、`selectionchange`，各記名稱、`performance.now()` 與選到的起訖；開發伺服器用自己的埠，走新增任務到標記設定那一步，選實體辨識，帶一份有英文與 😀 的資料
  2. 寫一支不提交的 `e2e/touch-trial.spec.ts`，以 `devices['iPhone 14']`（WebKit，先 `pnpm --filter e2e exec playwright install webkit`）與 `devices['Pixel 7']` 各跑：長按、以 `Selection.extend` 每 200 毫秒改一次尾端再停住、選字後點標籤、先點標籤再選字；另用桌面 Chrome 的裝置模式手動做一次，含拖把手
  3. 記下每一種的事件順序、最後一次 `selectionchange` 到停住的毫秒數、0.8 秒會不會在拖曳途中就到；把 `PV/span-text.tsx` 還原、刪掉那支測試，`git status --short` 是乾淨的。模擬拖不動系統的把手時照實寫「沒有查到」

  **結果**：兩種順序都做得到，但手指還按著、或兩端分兩次調時，0.8 秒會提早算選好（[結果一](https://github.com/label-suite/label-suite/issues/778#issuecomment-7993854097)）；第二次試出選取留得住，再調整會換掉剛才那一筆（[結果二](https://github.com/label-suite/label-suite/issues/778#issuecomment-7994091034)）。D9 已照兩次的結果改；沒有用真的手機試過。

- [x] 1.4 **先試匯入的記憶體**（D8）。用不提交的程式，在 `DS/prepared_import.py` 讀每一筆時只判斷形狀並累計，不寫進資料庫。照 2.5 的指令，在加上前後各量 `records370`、`columns1000` 與 `concurrent`（`--concurrent-mb 60`），另以不提交的案例量一個每筆都是 1 MiB 三元組、合計 200 MB 的檔案；兩種部署、每一種三次，取最高的。Lite 的記憶體超過上限時**不放寬、不必先問**，接著試 D8 的第二種做法（寫入之後、定版之前，分批讀回可公開的內容再算），再量一次。驗證：兩種做法（有試的）的最高值與選了哪一種，寫進核對表，2.3 照選定的做；`git status --short` 沒有留下程式。**第二種也超過時間或記憶體，或改動之前就超過，才停下回報**，附數字與 D8 的兩個選擇 [@backend-developer]

  今晚就做得了，不等合併；要用 #1200 的匯入程式，而且主機要閒置（不和 1.3 或別的建置同時）：
  1. `git worktree add --detach <暫存資料夾> b3c9d8b08`，在那裡 `pnpm install`；`scripts/measure-dataset-import.mjs` 暫時加 `triples`（照 `columns1000`，兩欄可公開：文字與約 1 MiB 的三元組，合計 200 MB，讀檔上限 90）。先不改程式，`node scripts/measure-dataset-import.mjs --compose docker-compose.yml --only records370,columns1000,triples,concurrent --concurrent-mb 60` 跑三次，再以 `--compose docker-compose.prod.yml` 跑三次
  2. 在 `DS/prepared_import.py` 的 `_FileReading._take`，`splitter.split` 成功之後，對分類是可公開的欄位以 `record.values` 判斷形狀並累計四個狀態，結果只留在物件上；同一組指令再各跑三次
  3. 記下兩次的讀檔秒數與記憶體高點（取最高）；Lite 超過 200 MB（三個同時 400 MB）就改試第二種：在 `add_files` 寫完一個檔案之後，以 `PublicContentRepository.public_pages` 分頁讀回再算，重跑一次。最後 `git worktree remove` 那個資料夾

  **結果**：讀檔時累計，Lite 的 20 萬筆是 201 到 202 MB，改動前是 195 到 211 MB，時間都在上限內。主 session 決定用第一種，一次匯入的上限改成 256 MB；第二種沒有量。數字與理由在 `design.md` D8。

## 2. 後端：匯入時記下整欄的事實

- [x] 2.1 案例檔與純函式：新增 `BT/contracts/prefill_source_cases.json`，一例給幾筆紀錄、欄位用途與選了哪些輸出類型，期望每一欄的形狀、有沒有缺，與每一種由哪一欄預填；涵蓋 sd §測試 第一列的每一項；兩邊不同的（只有三元組沒有位置）寫明另一邊的答案；**空清單的案例**：有幾筆是、全部是（`empty` 而且每一筆都有值，對不到任何一種）、和 `null` 一起、在字串欄位裡、和另一個同形狀的欄位一起（全部是空清單的那一欄不搶）。新增 `DS/column_facts.py`（`value_shape` 只判斷形狀、不建立整理過的內容；`classify_value` 才整理；`ColumnFactsScan`、`merge_facts`；有沒有值用 `DS/reading_rules.py` 現有的 `is_answer`（空清單算有值，和 #1159 的筆數同一個判斷），不另寫一份；只留每一欄的狀態，不留值）。先寫失敗的 `BT/unit/dataset/test_column_facts.py`：「缺值與形狀的規則和瀏覽器相同」的事實那一半、一個與多個檔案、空的檔案、某個檔案沒有那一欄、兩種形狀時合併的順序不影響（三種以上依檔案順序，和瀏覽器相同，都不預填）、零筆的檔案略過、有一個檔案沒有紀錄時整個版本沒有、`value_shape` 和 `classify_value` 對全部案例的形狀相同、數字的型別不同而形狀相同（匯入時 `record.values` 都是浮點數，一般的 `json.loads` 讀回還會有整數；`true` 在 Python 也是整數，但不是分數）、段落寫成字串或小數給 `-1`、多的子欄位不留。驗證：該檔與「後端檢查」通過（D1、D2） [@backend-developer]
- [x] 2.2 欄位與遷移：`DS/models/import_batches.py` 加 `public_column_facts`；`backend/alembic/versions/` 一支新的遷移，接在 #774 的 `b4e8d1c60a27` 之後（那時有更新的就接最新的，`alembic heads` 只有一個），兩種資料庫都用原生的加欄與減欄，**不用 batch 模式**。先寫失敗的 `BT/integration/dataset/test_column_facts_migration.py`：spec database-migration 的三個 Scenario（含每一個觸發器還在）與欄位說明。`BT/integration/dataset/test_dataset_schema.py` 的欄位表、`test_sealed_immutable.py` 的 `CHANGES` 各多這一欄，`test_task_creation_migration.py` 的版本表多一列。依實作校正 `docs/diagrams/architecture/data-table-dictionary.mdx` 與 `database-schema.er.json`，標記已落地與 Alembic revision；`config_payload` 的 `prefill_fields{}` 與 `annotation_record` 的五種形狀一起核對：前者由 3.2 落地，後者用 #774 的文字。驗證：該檔與 `BT/integration/test_migrations.py`、`test_dataset_migration.py`、`test_db_comments_postgres.py` 兩輪；`pnpm check:er && pnpm check:specs`；「後端檢查」（等 2.1） [@dba]
- [x] 2.3 匯入與草稿：`DS/prepared_import.py`（`PreparedFile.column_facts`，只累計可公開的欄位，讀檔時順便累計，D8）、`DS/service/importing.py` 的 `add_files`、`DS/repository/drafts.py` 的 `_COPIED_BATCH_COLUMNS` 與改成受保護的那一句 `UPDATE`、`DS/service/sealing.py`。先寫失敗的 `BT/integration/dataset/test_column_facts_stored.py`：「每個可公開欄位都有紀錄」「紀錄裡沒有受保護的欄位」「整欄紀錄和分類不同不得定版」「保留的批次帶著整欄的紀錄」、草稿的 `note` 改成受保護後紀錄也沒有它、定版後改不動。`#1295` 已合併時加「內容已刪除的版本」。驗證：該檔與 `BT/integration/dataset/` 全部兩輪；舊的斷言不改，只有三處因為多一欄而跟著加，不放寬：2.2 的 `test_dataset_schema.py`、`test_sealed_immutable.py`，與 `BT/support/leak_scan.py` 逐字比對的那一句定版查詢；「後端檢查」（等 2.2） [@backend-developer]
- [x] 2.4 讀的入口：`DS/repository/column_facts.py`（只選兩欄，不碰分類清單）、`DS/service/column_facts.py`（`version_column_facts`、`read_prefill`），由 `DS/service/__init__.py` 匯出；`read_prefill` 先把 `NumberText` 變成浮點數再判斷，不然數字會被當成標籤。先在 2.3 的測試檔寫失敗的案例：跨檔合併、沒有紀錄的批次、**一個沒有紀錄的舊檔案加一個新檔案（整個版本沒有事實，不是錯誤）**、一個零筆的檔案加一個新檔案（照新檔案）、草稿與不存在的版本是程式錯誤。`critical-coverage.json` 的 `answer-isolation` 加 `DS/column_facts.py`、`DS/repository/column_facts.py`、`DS/service/column_facts.py`、`DS/repository/versions.py`、`DS/service/importing.py`、`DS/service/sealing.py`；先在 `BT/lint/test_answer_isolation_paths.py` 寫失敗的「漏列讀內容的檔案時失敗」另一半（讀整欄紀錄的檔案）：整欄的紀錄另用一個名單，只看檔案自己有沒有用到 `public_column_facts`、`version_column_facts` 或 `ColumnFactsRepository`，不沿著呼叫往外找。**不放進 `COLUMNS`**，那會依方法名稱點名 80 個不相干的檔案；原本四個內容欄位的檢查一樣嚴。驗證：兩輪、「後端檢查」、`node --test scripts/tests/check-critical-coverage.test.mjs`（等 2.3） [@backend-developer]
- [x] 2.5 **量匯入。** 先在 `scripts/tests/measure-dataset-import.test.mjs` 寫失敗的判斷，`scripts/measure-dataset-import.mjs` 加一種案例 `triples`：每筆約 1 MiB、都是三元組，合計 200 MB，讀檔上限 90 秒；這一種留在腳本裡，因為 spec 要它，而它是單筆最大的情況。`LIMITS.memoryMb` 改成 256；三個同時的上限現在是它的兩倍，改成自己的常數 400，不跟著變。既有測試裡寫死 200 與 400.1 的那幾則照新的上限改。以加上紀錄之前的提交與現在的程式各跑 `node scripts/measure-dataset-import.mjs --compose docker-compose.yml --only records370,columns1000,triples,concurrent --concurrent-mb 60` 與 `--compose docker-compose.prod.yml` 的同一組，各三次、取最高的：整個指令跑三次，**不要在同一個 `--only` 重複同一種**，腳本只判斷最後那一次；之前的提交用同一支新的腳本。主機閒置，後端 2 顆 CPU、1 GB。把前後的讀檔、寫入、整個請求與記憶體高點，和 #1199 的數字（`records370`：讀檔 10.4／15.7 秒、整個請求 39.7／59.0 秒、記憶體 197／175 MB；三個同時：238／227 MB）並列寫進 PR，留給 `acceptance.md`。驗證：`node --test scripts/tests/measure-dataset-import.test.mjs`；加上紀錄之後每一次的結束碼都是 0。**記憶體超過 256 MB（三個同時 400 MB）或時間超過時停下回報，不再放寬，不開始群組 3**（D8；等 2.4） [@backend-developer]
- [x] 2.6 重新產生 `openapi.json` 與前端型別並確認與 `api-contract.md` 一致：這一組不改契約。在 `CHANGELOG.md` 的 Unreleased 寫一句：升級前匯入的資料集沒有預填，重新上傳檔案才有。驗證：`pnpm api:sync` 之後 `git status --porcelain -- backend/openapi.json docs/diagrams/architecture/api.openapi.json frontend/src/api/generated` 沒有輸出（等 2.5） [@backend-developer]

## 3. 後端：設定、預填來源與兩個讀取

- [x] 3.1 哪一欄預填哪一種：`TK/prefill_sources.py`（`prefill_sources`），照 sd 的五步，只看清單登錄的形狀與 `entitySource`。先寫失敗的 `BT/unit/task/test_prefill_source_cases.py`，跑 2.1 的全部案例；另驗宣告的欄位：輸出、沒有用途、空字串、不存在、不可公開、形狀不符、物件陣列而沒有宣告、宣告了別的輸出類型時不理它。驗證：該檔與「後端檢查」（D2） [@backend-developer]
- [x] 3.2 宣告的預填欄位原樣保留：`TK/task_settings_rules.py` 的 `StoredSettings.prefill_fields`、`TK/service/task_create_payload.py` 的 `build_config_payload`、`TK/service/settings_update.py` 與其他每一條會寫新設定版本的路；一共三個呼叫：`settings_update.py` 的 `_payload` 與基本資料的儲存、`dataset_update.py` 的 `_after`（#1200，D11），都從 `stored.prefill_fields` 帶過去。`settings_update.py` 在 #1200 之後算 396 行、上限 400，只加這兩行。先寫失敗的 `BT/integration/task/test_prefill_fields_kept.py`：spec task-settings 的三個 Scenario，與上傳的設定檔寫了它時被拒絕。驗證：該檔、`BT/integration/task/test_task_basic_info_update.py`、`test_task_label_config_update.py`、`test_task_sampling_update.py`、`test_task_settings_read.py` 兩輪；「後端檢查」（等 3.1） [@backend-developer]
- [x] 3.3 外框的設定：`TK/workspace_settings.py` 的 `workspace_outputs`、`TK/schemas/annotation_workspace.py`、`AnnotationWorkspaceService.open`（不再用清單也用的 `output_types_of`；`OutputTypeOption` 不改）。允許無法判定經 `keep_always_on` 讀，因為 `frozen_settings` 直接拿存著的設定。`TK/repository/annotation_tasks.py` 既有的那一句多取 `config_version_id`，給警告的 log 用，不多一句查詢。輸出設定的清單經新的 dependency `get_output_settings_catalog` 注入，外框與預填都從它拿；它放在 `TK/service/annotation_workspace.py` 的 `get_annotation_workspace_service` 旁邊，因為 `output_settings.py` 在 #774 之後已經 400 行。先寫失敗的 `BT/unit/task/test_workspace_settings.py`（「缺少必要的設定」每一種、「選填的缺了照常」、固定允許的三種、帶記號的鍵都不見、log 有設定版本與原因代碼而沒有內容），改 `BT/unit/task/test_annotation_workspace_schemas.py` 的名單（外框加兩個 Scenario 的欄位），在 `BT/integration/task/test_annotation_workspace_frame.py` 加「每一種輸出類型只給登錄的設定」「設定不完整時的外框」。同一次跑 `pnpm api:sync`，產生的檔案一起提交。驗證：兩輪；`cd backend && uv run pytest tests/unit/test_openapi.py tests/unit/test_openapi_components.py`；`pnpm --filter frontend typecheck`；「後端檢查」（等 3.2） [@backend-developer]
- [x] 3.4 一筆題目的預填：`TK/service/item_texts.py` 的 `content` 改成 `answering`（在快照裡只讀值）與 `prefills_of`（快照之後，和 `item_fields` 在同一個執行緒整理），`AnnotationWorkspaceService.item`；資料集版本 `AnnotationTaskRow` 已經有。`prefills` 的 schema。先寫失敗的 `BT/integration/task/test_workspace_prefill.py`，都經真的匯入與路由：`[04-02-S133]`、`[04-02-S134]`、`[04-02-S135]`、`[04-02-S136]`、`[04-02-S137]`、`[04-02-S366]`、「八種形狀都帶得進」「對不準就不帶入」「少一筆就整欄不預填」的三種、「空清單怎樣算」（四種，`empty` 的內容固定；宣告的欄位也驗）、「純模式不給編實體」四種的回應、「以前匯入的資料集」「舊檔案和新檔案在同一個版本」（`200`，不是 `500`）「只給列出的內容」「存著的資料壞了」、沒有位置的三元組給 `null`；以 SQL 監聽確認沒有來源的欄位沒被點名、不讀受保護的表與分類清單、一律比 #1279 剛好多一句（整欄的事實每一筆都讀，設定不完整時也一樣，句數才看不出原因）、預填的數字是數字而不是字串、句數不隨資料集大小改變。#1279 的「題目裡完全沒有的」照新的 spec 改成「沒有拿來預填的輸出欄位」。驗證：該檔與 `BT/integration/task/test_annotation_workspace_item.py` 兩輪；「後端檢查」（等 3.3） [@backend-developer]
- [x] 3.5 重新產生 `openapi.json` 與前端型別並確認與 `api-contract.md` 一致，逐欄核對兩個回應。`critical-coverage.json` 的 `answer-isolation` 加 `TK/prefill_sources.py`、`TK/workspace_settings.py`。驗證：`pnpm api:sync` 之後沒有新的差異；`BT/integration/test_exported_document.py` 兩輪；`pnpm --filter frontend typecheck`；`node --test scripts/tests/check-critical-coverage.test.mjs`；「後端檢查」（等 3.4） [@backend-developer]

## 4. 後端：隔離、輸出類型與回應大小

- [x] 4.1 隔離。沿用 #1279 的 `BT/support/annotation_world.py`（`annotation_world`、`by_split`）與 `fixed_items.py`。先寫失敗的 `BT/integration/task/test_workspace_prefill_isolation.py`：`[04-02-S147]`、`[03-02-S254]` 的預填那一部分、「只差受保護內容的兩份資料集」（有預填、少一筆、宣告的欄位三種任務；每一筆、兩種語言、兼任專案負責人；**比對前不得排序**）、「比對真的抓得到」（常駐的兩個反例，不改產品的程式）、「沒有預填的回應都相同」的六種（每一種的每個變體各讀一次，含一個舊檔案加一個新檔案）、「每一筆的幾種預填相同」（含空清單，只差切分的兩筆空清單逐字相同）；`BT/integration/test_dataset_leak_scan.py` 的受派標記員改用有預填的任務，不加例外。驗證：兩輪與「後端檢查」（D7；等 3.5） [@backend-developer]
- [x] 4.2 不依輸出類型的名稱：先寫失敗的 `BT/integration/task/test_workspace_new_output_type.py`（清單多一種虛構的、沿用既有的互動種類與形狀，外框與預填都有它；以 `get_output_type_catalog`、`get_output_settings_catalog` 換掉清單，`presentation` 與 `answer_rules` 用 #774 的 `BT/support/output_entries.py` 登錄）與 `BT/lint/test_answering_no_type_names.py`（本單新增的後端檔案、`AW/` 與 `AC/`，字串常數不得等於任何輸出類型的鍵。`free_text` 也是互動種類：只有 `AW/answering/output-controls.tsx` 可以寫八種互動種類，而且只能當查表的鍵。**反例都要失敗**：別的檔案寫 `"free_text"`；拿 `key` 和 `"free_text"` 比，寫在別的檔案與寫在查表的檔案各一；資料夾還不存在時不算失敗，群組 9 再確認掃到檔案）。驗證：前者兩輪；「後端檢查」（D6；等 4.1） [@backend-developer]
- [x] 4.3 依實作校正 `docs/diagrams/architecture/` 的 `backend-modules.mdx`、`endpoint-authorization.mdx`，拿掉本單的「規劃中」，併到 #1279 的節底下；`error-codes.mdx` 確認不必改。重新產生 `openapi.json` 與前端型別並確認與 `api-contract.md` 一致。驗證：`pnpm check:specs`；`pnpm api:sync` 後那三處 `git status --porcelain` 沒有輸出；「後端檢查」（等 4.2） [@backend-developer]
- [x] 4.4 **量一筆 1 MiB。** `scripts/measure-annotation-reads.mjs` 與 `BT/support/annotation_volume.py` 加「一筆 1 MiB 的預填」（那一支現在的 `LARGE.most` 是 5 MiB，只用在沒有預填的題目；新的案例自己有 10 MiB 的上限）。`annotation_volume.py` 直接寫資料表、不經匯入，所以要自己寫入 `public_column_facts` 與含三元組欄位的分類，不然量到的是沒有預填：幾乎全是只有空字串的三元組，資料集 10 筆與 200,000 筆。先在 `scripts/tests/measure-annotation-reads.test.mjs` 寫失敗的判斷。後端限 1 GB、2 顆 CPU，主機閒置，兩種資料庫各量，記下時間、回應大小與記憶體高點，寫進 PR，並校正 `api-contract.md` §大小 的「算出來的」。驗證：`node --test scripts/tests/measure-annotation-reads.test.mjs`；兩次結束碼 0。**回應超過 10 MiB，或任何一次超過 PostgreSQL 5 秒、SQLite 10 秒，停下回報，不進關卡**（D8；等 4.3） [@backend-developer]

## 5. 前端：把控制項搬到共用處（可和 2 到 4 同時）

行為一點都不變（D4）。既有的測試檔可以跟著元件搬家，**只准改匯入路徑、語言檔的名稱與檔名，斷言一個都不改**；還沒搬的測試照舊通過。每個 task 的檢查通過就提交一次。

- [x] 5.1 字與小零件：語言檔 `answerControls`（由 `taskNew` 的 `labelConfig.preview`、`selector`、`bypass` 搬出共用控制項用到的鍵，內容不改；設定面板與預覽外殼的留著）、`frontend/src/lib/i18n/index.ts`。`PV/` 的 `answer-chip`、`item-name`、`marked-span-list`、`span-rejection`、`triple-end`、`taxonomy-selected-tag`、`css-vars`、`bypass-tick`、`prefill-error-list`，`span-parts` 的 `TypeChips` 與 `bypass-area` 的 `BypassRegion` 搬到 `AC/`；`relation-entity-notice` 留在 `PV/`，由新增任務當內容傳入。改 `scripts/check-component-reuse.mjs` 的 `NOT_SAME`（刪掉 `answer-chip.tsx` 那一列）與 `design/system/design-gaps.md` G-50 的路徑。先寫失敗的「作答控制項的文字只有一份」（`frontend/src/lib/i18n/index.test.ts`：兩語言搬移前後逐字相同，以搬移前的內容當固定值）與鍵集一致。驗證：`cd frontend && pnpm exec vitest run src/lib/i18n src/components/answer-controls src/features/task-management`；`node scripts/check-component-reuse.mjs`；`pnpm test:scripts`；「前端檢查」 [@frontend-developer]
- [x] 5.2 規則與讀設定：`LC/` 的 `span-rules`、`snap-selection`、`entity-palette`、`text-positions`、`dimension-range`（後兩個是 #1159 的）連同測試搬到 `AC/`（`entity-palette` 以相對路徑讀 `data-palette.css?raw`，跟著改）；讀設定的函式收成 `AC/answer-settings.ts`（ui 的表，含 `LC/settings/taxonomy-tree-model.ts` 讀樹的兩個）；`LC/prefill/check-prefill-positions.ts` 判斷一個位置的那一段（`reasonOf`）成為 `AC/prefill-position.ts`：收位置與每一段的字數，分得出「起訖不合法」與「超出原文」，新增任務把兩種都對到現在的 `outOfRange`，句子不變。先寫失敗的 `AC/answer-settings.test.ts`、`AC/prefill-position.test.ts`（含 😀、👍🏽、單獨的代理字元，兩種原因各一例）。驗證：`cd frontend && pnpm exec vitest run src/components/answer-controls src/features/task-management`；「前端檢查」（等 5.1） [@frontend-developer]
- [x] 5.3 原文與選擇器：`span-text`、`span-sources`、`use-entity-marks`、`taxonomy-selector`、`regression-slider`、`relation-builder`、`relation-triples` 搬到 `AC/`，「無法預覽」留在 `PV/` 當內容傳入；值由外面給。`span-text` 切開文字的畫法與測試用的元素不變，手指的部分在 8.4。`AC/` 的檔案不 import `features/`，也不讀 API 型別。先替每一個改成「值由外面給」的寫失敗的測試：給值就畫、改了就回報、自己不藏值。驗證：同 5.2（等 5.2） [@frontend-developer]
- [x] 5.4 八種控制項：由 `PV/` 的八個 `*-preview.tsx` 與 `entity-relation-preview.tsx` 分出 `AC/` 的 `single-choice-control`、`score-control`、`sequence-control`、`entity-control`、`relation-control`、`entity-relation-control`、`free-text-control`（多選就是 `TaxonomySelector`）；`PV/` 的檔案只剩讀設定、記試標的內容與傳字。先寫失敗的同名測試，每一種各驗「給值就畫、改了就回報」。驗證：同 5.2（等 5.3） [@frontend-developer]
- [x] 5.5 **證明新增任務沒有變。** (a) `cd frontend && pnpm exec vitest run src/features/task-management src/components` 全部通過；`git diff -M origin/main -- '*.test.ts' '*.test.tsx'` 裡既有測試的差異只有匯入、語言檔名稱與檔名，逐檔列在提交說明；(b) 以自己的埠跑 `e2e/task-management/` 的 `task-new-step-two`、`task-new-step-two-handover`、`task-new-pair-segments`、`task-new-preview-look`、`task-new-dialogue`、`task-new-prefill-rules`、`task-settings-edit`、`task-settings-preview-look`，一個字都不改就通過；(c) 封存的 `2026-12-22-label-preview-prototype-styles` 與 `2026-12-23-preview-remaining-styles` 的 `style-map.json` 各重跑一次 `scripts/compare-prototype-impl.mjs`，結果和搬之前相同。驗證：三項的輸出摘要寫進 PR；「前端檢查」。**有一項不同就在這一組修好，不帶著差異往下做**（等 5.4） [@frontend-developer]

## 6. 關卡：第一次審查

- [x] 6.1 併入最新的 `origin/main`，跑「後端檢查」「前端檢查」、`pnpm api:sync` 零差異、`pnpm test:scripts`、`pnpm check:specs`、`pnpm check:er`，推上草稿 PR，CI 全部 `success`，`coverage` job 的 `answer-isolation` 前後端都不低於 90%；再由主 session 以 `codex exec` 審查群組 1 到 5 的差異，特別看：標記員拿得到哪些設定與欄位、六種沒有預填的回應、整欄的紀錄有沒有碰到受保護的欄位、新增任務的行為有沒有變。Critical 與 High 由寫那段程式的角色修好、重審。驗證：PR 上有審查留言，沒有未解決的 Critical 或 High；**通過之前不開始群組 7**（D10） [@backend-developer] （Codex 審查共六輪，最後一輪沒有 blocking finding；CI 見 12.2）

## 7. 前端：答案的規則（還沒有畫面）

- [x] 7.1 兩邊的對應相同：先寫 `frontend/src/features/task-management/task-new/dataset/prefill-source-cases.test.ts`（「和新增任務的對應相同」），以 `scanPrefill`、`dataset/field-profile.ts` 的 `completeColumns`（#1159）與 `LC/prefill/plan-prefill.ts` 的 `planPrefill` 走一遍，讀 `backend/tests/contracts/prefill_source_cases.json` 跑全部案例，照標明的例外比對。預期不改產品程式就通過；不通過時先判斷是案例寫錯還是兩邊真的不同，真的不同就停下回報。另做一次暫時改掉一邊的規則、確認測試會紅，不提交。驗證：該檔與「前端檢查」（D2） [@frontend-developer]
- [x] 7.2 答案的形狀與預填：`AW/answering/answer-values.ts`（控制項的值與字典五種形狀互換）、`AW/answering/read-prefill.ts`（八種 `shape` 變成起始值，`empty` 是空白、個數不加，加沒帶入的清單與個數）。先寫失敗的同名測試：`[04-02-S112]`、`[04-02-S300]`、sd §畫面用這些資料時要守的 的每一列、「兩種輸出類型合成一句」的個數、「不認得的關係類型」「選得太多」「起訖顛倒與小於 0」、互換之後不變、沒有的位置不放鍵、位置照字元。型別先用 `AW/answering/answering-data.ts`。驗證：`cd frontend && pnpm exec vitest run src/features/annotation/annotation-workspace/answering` 與「前端檢查」（等 7.1） [@frontend-developer]
- [x] 7.3 狀態與整筆答案：`AW/answering/answer-check.ts`、`AW/answering/use-item-answer.ts`。先寫失敗的同名測試：`[04-02-S102]`（五種句子）、`[04-02-S103]`、「每一種怎樣算已作答」、「重新讀取不蓋掉已改的」、取消「無法判定」後照預填重新開始、一塊的改變不動到別塊、換掉一筆標記時位置不變而且不多一筆（手指再調整時用，D9）、答案完全由 `use-item-answer` 拿得到。驗證：同 7.2（D5；等 7.2） [@frontend-developer]

## 8. 前端：共用控制項加上工作區的行為

每個新的 prop 都要有「不給時和現在相同」的測試（D4）。每個 task 結束都重跑 `cd frontend && pnpm exec vitest run src/components/answer-controls src/features/task-management` 與「前端檢查」，通過就提交一次。

- [x] 8.1 單選、多選與長標籤：`AC/taxonomy-selector.tsx` 的 `limitMessage`、`phoneSheet`；`AC/answer-chip.tsx`、`taxonomy-selected-tag.tsx`、`marked-span-list.tsx`、`relation-builder.tsx` 的折行。先寫失敗的測試：`[04-02-S81]`、`[04-02-S82]`、`[04-02-S85]`（含選擇器開著時看得到那一句、上限 0）；先量並確認現在的長標籤真的會超出，再改；「四十個字母的標籤」「一般長度的標籤不變」由 `e2e/task-management/task-new-preview-look.spec.ts` 加兩則，既有的不改。驗證：上面的指令；該 E2E 以自己的埠通過 [@frontend-developer]
- [x] 8.2 評分：`AC/regression-slider.tsx`、`score-control.tsx` 的 `unscored`、`cleared`、`error`，以及「有沒有動過」。先寫失敗的測試：`[04-02-S87]`、`[04-02-S88]`、`[04-02-S90]`、`[04-02-S91]`、`[04-02-S92]`、`[04-02-S93]`、`[04-02-S94]`、`[04-02-S316]`；範圍不看級距；小標與錯誤連到滑桿與輸入框。驗證：上面的指令（等 8.1） [@frontend-developer]
- [x] 8.3 圈範圍與實體：**先證明選取留得住**（D9），以不提交的程式在新增任務的實體辨識預覽，`devices['Pixel 7']` 與 `devices['iPhone 14']` 各一次：選字停住後更新清單而原文不重畫，選取還在、再調整一端仍是同一次；結果寫進 PR。留不住就照 D9 的第二種畫法，並先改 D9。再做 `AC/sequence-control.tsx`、`entity-control.tsx`、`use-entity-marks.ts`、`span-rejection.tsx` 的 `refuseOverlap`、`overlapMessage`、`snapNotice`，與「換掉這一筆」（比相交時不算它自己，被拒絕就留著原本的）。先寫失敗的測試：「選好之後再調整就換掉那一筆」的 (1) 到 (3)、`[04-02-S96]`、`[04-02-S97]`、`[04-02-S98]`、`[04-02-S99]`、`[04-02-S100]`、`[04-02-S101]`、`[04-02-S105]`、`[04-02-S292]`、`[04-02-S306]`、`[04-02-S319]`、`[04-02-S320]`；拒絕訊息裡長的文字只寫前 30 個字。**量長的原文**：一筆 200,000 個字元（含 😀，連同預填不超過一筆紀錄的上限 1 MiB）、5,000 個預填範圍，在瀏覽器量到原文畫出來、以及再標一筆各花多少毫秒，並記下其中位置換算占多少；換算超過 100 毫秒時，`AC/text-positions.ts` 加一次走完整段、換算全部位置的函式給 `span-text` 與清單用，並以隨機的位置（含小於 0、超過結尾與單獨的代理字元）證明結果和 `positionToIndex` 相同。數字寫進 PR。驗證：上面的指令（等 8.2） [@frontend-developer]
- [x] 8.4 鍵盤與手指圈選：`AC/span-text.tsx` 的 `keyboardSelect`、`touchSettle`，超過 300 行時把游標與計時各搬成 `AC/use-span-cursor.ts`、`AC/use-touch-settle.ts`。手指照 D9 的五條：放開才計時、選取留著、同一次的判斷、`pointerdown` 取選取、選取還在時不重畫原文。先寫失敗的測試（假的時鐘）：「手指停住就算選好」「手指還按著不算停住」「選取結束之後是新的一筆」、`touchcancel`、選取還在時原文的文字節點是同一個、捲動不結束、「滑鼠不必等」「鍵盤的取消與換筆」、換筆與勾「無法判定」時取消計時、方向鍵、`Shift`、`Home`、`End`、`Enter`、`Esc`、不攔 `Alt`、一次只在一段、游標不停在一個字元中間（😀）；上下與行首行尾要看實際的折行，由 10.3 在瀏覽器裡證明。驗證：上面的指令（D9；等 8.3） [@frontend-developer]
- [x] 8.5 三元組與整合：`AC/relation-builder.tsx`、`relation-triples.ts`（主體與客體可以沒有位置）、`relation-control.tsx`、`entity-relation-control.tsx` 的 `duplicateMessage`、`cascadeMessage`、`framed`、`onAnnounce`。先寫失敗的測試：純模式的控制項與沒有實體的那一句（S106 由 10.5 主責）、`[04-02-S108]`、`[04-02-S109]`、`[04-02-S110]`、`[04-02-S111]`、`[04-02-S113]`、`[04-02-S318]`（四種，含整合模式；滑鼠、鍵盤、手指與兩種語言，部分重疊時圈選一完成就拒絕）、手指選好後按 `E1/Arg1` 用按下那一刻的選取、待填的範圍再調整時換掉；S109 五種、兩種語言；「選取不是既有實體」「沒有位置的一端不算用到」「再圈一次時選定的類型不變」、重複時比合併鍵、「焦點與朗讀」。驗證：上面的指令（等 8.4） [@frontend-developer]
- [x] 8.6 自由文本與無法判定：`AC/free-text-control.tsx` 的 `limitMessage`、`counter`（字數用 `text-positions.ts`），`AC/bypass-tick.tsx` 的 `ruled`，各控制項的 `headingLevel`。先寫失敗的測試：`[04-02-S114]`、`[04-02-S115]`（打字、貼上、輸入法選字三種）、「勾了只清空那一塊」、自由文本勾「無法判定」時題目讀得到、整合時兩個勾選。驗證：上面的指令；重跑 5.5 的 (a)、(b)、(c)，既有的斷言仍然一個都沒改，(c) 只多長標籤那一處（等 8.5） [@frontend-developer]

## 9. 前端：接進標記工作區

- [x] 9.1 題目卡：`AW/question-card.tsx` 的 `InputFields`、`QuestionFields` 加「哪些要顯示」與配對的排法。先寫失敗的 `AW/question-card.test.tsx`：`[04-02-S73]`、`[04-02-S74]`、`[04-02-S75]`、`[04-02-S76]`、`[04-02-S78]`、`[04-02-S79]`、`[04-02-S80]`、`[04-02-S322]`（題目卡、圈選與自由文本三種路徑）、「內容只當文字」，兩邊都缺時只有第一則朗讀。驗證：`cd frontend && pnpm exec vitest run src/features/annotation` 與「前端檢查」 [@frontend-developer]
- [x] 9.2 標記卡與區塊：`AW/answering/output-controls.tsx`（以互動種類查表）、`output-block.tsx`、`annotation-card.tsx`。先寫失敗的同名測試：`[04-02-S37]`、`[04-02-S71]`、`[04-02-S72]`、`[04-02-S77]`、`[04-02-S145]`、「多一種輸出類型不必改程式」「哪些任務有這個選項」「對話串的任務」、沒有分隔線與外框、標題的層級。驗證：同 9.1；`cd backend && uv run pytest -m lint -p no:xdist tests/lint/test_answering_no_type_names.py` 通過而且掃到 `AW/`、`AC/` 的檔案，除了查表的那一個沒有別的例外（D6；等 9.1） [@frontend-developer]
- [x] 9.3 預填的呈現與沒帶入的說明：接上 7.2 的清單。先寫失敗的 `AW/answering/output-block.prefill.test.tsx`：`[04-02-S89]`、`[04-02-S301]`、`[04-02-S302]`、`[04-02-S310]`、`[04-02-S312]`、`[04-02-S317]`、`[04-02-S321]`（八種、兩種語言、判斷結果不擋）、`[04-02-S323]`；不符的那一句整頁只有一次，在標記卡最上面；帶記號的內容不在任何說明裡。驗證：同 9.1（等 9.2） [@frontend-developer]
- [x] 9.4 整筆接進頁面：`AW/answering/item-answering.tsx`、`AW/question-card.tsx` 的 `QuestionArea`、`workspace-model.ts`、`workspace-screen.ts` 與 `workspace-reads.ts`（`QuestionState` 多預填與設定；失敗時留著暫代的那一份；**已經畫出來之後背景重讀失敗時照舊顯示**，現在會換成失敗的樣子，作答就不見了，D12）、`AW/annotation-workspace-view.tsx`、語言檔 `annotationWorkspace`（還不能儲存的說明換字，#1279 的那一句只留給全部都要在對話串圈選的任務）。先寫失敗的 `frontend/src/app/annotation-workspace-page.answering.test.tsx`：`[04-02-S05]`（從 `AW/question-card.test.tsx` 移過來，加「缺少必要的設定」）、「還不能作答的說明」「會清掉的」「設定改了就重新開始」（同一筆：退回草稿、改標籤、再發布）「不會清掉的」（重讀的設定內容相同時鍵不變；視窗寬度改變時不重新掛載、背景重讀成功與失敗、換語言；**換語言後外框讀取失敗、先讀好的下一筆自己的讀取失敗各一則**，另驗這兩種遇到 `403`、`404` 時仍整塊換掉）「沒有任何寫入」（監聽請求）、讀題目途中沒有標記卡、手指的選取還在時換筆（計時取消，選取與標記不帶到下一筆）、`outputType` 找不到時忽略、沒有題目卡時「重試」之後的焦點在標記卡的第一個標題。`e2e/shared/annotation-workspace-page.ts` 的 `READ_ONLY_NOTE` 與用到它的 #1279 測試跟著換字；刪掉 `answering-data.ts`，換成產生的型別；`read-prefill.ts`、`answer-values.ts` 加進 `critical-coverage.json` 的 `answer-isolation` 前端清單。依實作校正 `docs/diagrams/architecture/frontend-routes.mdx`，拿掉本單的「規劃中」。驗證：`cd frontend && pnpm exec vitest run src/app src/features/annotation src/lib/i18n`；`node --test scripts/tests/check-critical-coverage.test.mjs`；`pnpm check:specs`；「前端檢查」（D5、D12；等 9.3） [@frontend-developer]

## 10. E2E

- [x] 10.1 準備資料：新增 `e2e/shared/annotation-answering.ts`，以產品的操作建立並發布八種輸出類型、配對、有預填、少一筆與有空清單的任務；`e2e/shared/annotation-workspace-page.ts` 加圈選（滑鼠、鍵盤、手指）與各控制項的操作；`e2e/shared/task_db.py` 只加「宣告預填欄位」，只對草稿、防護不變。驗證：每一種各建一次並以端點讀回；`pnpm --filter e2e test:static` [@frontend-developer]
- [x] 10.2 新增 `e2e/annotation/annotation-answering-controls.spec.ts`：`[04-02-S83]`、`[04-02-S84]`（1440 與 375）、`[04-02-S86]`（量到 100 毫秒內）。驗證：以自己的埠、`--repeat-each=3` 通過（等 10.1） [@frontend-developer]
- [x] 10.3 新增 `e2e/annotation/annotation-answering-spans.spec.ts`，都用真的拖曳：`[04-02-S95]`、`[04-02-S104]`、`[04-02-S290]`、`[04-02-S298]`、`[04-02-S307]`、`[04-02-S373]`；S95 的三種與 S104 的四種方式（含手指停住 0.8 秒、停住後再調整一端只有一筆，與提早點類型）都在主責的那一則裡，手指用 Chromium 的裝置模擬；CI 只有 Chromium，WebKit 在本機以 `devices['iPhone 14']` 跑同一組手指的步驟，結果寫進 PR。另加「折成好幾行的文字」：上、下、`Home`、`End` 依畫面上的行移動。驗證：同 10.2（等 10.2） [@frontend-developer]
- [x] 10.4 新增 `e2e/annotation/annotation-answering-relations.spec.ts`：`[04-02-S107]`（四種，含全程只用鍵盤；兩種語言）、整合區塊刪除實體。驗證：同 10.2（等 10.3） [@frontend-developer]
- [x] 10.5 新增 `e2e/annotation/annotation-answering-prefill.spec.ts`：`[04-02-S106]`（四種，兩種語言）、`[04-02-S146]`（四種，空清單的不算已作答）、`[04-02-S385]`（三種，不同的那一筆指派給別人）、「宣告欄位用途是背景參考就載入」的畫面、「受保護的資料不在預填裡」（畫面、網址與瀏覽器儲存都沒有記號）。驗證：同 10.2（等 10.4） [@frontend-developer]
- [x] 10.6 新增 `e2e/annotation/annotation-answering-layout.spec.ts`：`[04-02-S01]`（從 `e2e/annotation/annotation-workspace-open.spec.ts` 移過來，加上作答那一半）；「很長的名稱在手機」；375、768、1024、1440 整頁不左右滑，八種都按得到。驗證：同 10.2；`e2e/annotation/` 全部以自己的埠通過（等 10.5） [@frontend-developer]

## 11. 原型對照與第二次審查

- [x] 11.1 校正 `style-map.json` 的前端 selector，啟動自己的前後端，跑 `node scripts/compare-prototype-impl.mjs openspec/changes/annotation-answering/style-map.json --frontend <網址>`，除了 ui 兩張例外表沒有其他差異；W5 到 W12 的數值改成實際量到的，尤其是已選標籤的框色。量不到的照 ui §版面與控制項對照 與 §畫面狀態 的表逐格看，1440 與 390、淺色與深色、中文與英文。驗證：結束碼 0，回報輸出與看過的格子 [@frontend-developer]
- [x] 11.2 **第二次審查。** 本機檢查與 CI 同 6.1；主 session 以 `codex exec` 審查群組 7 到 11 的差異，特別看：字元與索引的換算、預填只帶一次、換筆時殘留什麼、每一塊的狀態判斷、鍵盤焦點、新增任務有沒有給到工作區的 prop。驗證：PR 上有審查留言，沒有未解決的 Critical 或 High（D10） [@frontend-developer] （同一次審查的六輪之內，最後一輪沒有 blocking finding；CI 見 12.2）

## 12. 整體檢查

- [x] 12.1 併入最新的 `origin/main`，照 D11 對齊；別的單在這段期間合併而改到同一批檔案時，重跑群組 2 到 4 的測試。本機執行並回報摘要：「後端檢查」、`pnpm api:sync` 零差異、「前端檢查」、`pnpm --filter e2e test:static`、`pnpm test:scripts`、`pnpm check:specs`、`pnpm check:er`、`pnpm check:scenarios --page 03-02,04-02`、`pnpm exec openspec validate annotation-answering --strict`；`git diff --name-only origin/main...HEAD` 沒有 `docs/specs/`、`design/prototype/`、`design/system/tokens/` [@backend-developer] （整套以 CI 51432621685 證明，在 `a2731b5bc`；最後的 head 由主 session 在合併前看）
- [x] 12.2 推上 PR 後，以 CI 證明本機沒有跑的全部測試並回報每個 job 的連結：`backend-sqlite`、`backend-postgres`（0 skipped）、`backend-redis`、`coverage`、`frontend` 與 E2E 的各段、`api-contract`、`compose`、`scenario-coverage`。驗證：全部 `success`；有偶發失敗要查出原因，不靠重跑過關 [@backend-developer] （CI [51432621685](https://github.com/label-suite/label-suite/actions/runs/51432621685)，`a2731b5bc`，35 個 job 全部成功，含 macOS；最後的 head 由主 session 在合併前看）

## 75 條的主責測試

都是 04-02；＊是只驗一部分的 13 條。

| 在哪裡驗         | task | 編號                                                           | 條數 |
| :--------------- | :--- | :------------------------------------------------------------- | ---: |
| 後端 integration | 3.4  | S133＊、S134、S135＊、S136、S137、S366                         |    6 |
| 後端 integration | 4.1  | S147                                                           |    1 |
| 前端 unit        | 7.2  | S112、S300                                                     |    2 |
| 前端 unit        | 7.3  | S102＊、S103＊                                                 |    2 |
| 前端             | 8.1  | S81、S82、S85                                                  |    3 |
| 前端             | 8.2  | S87、S88、S90、S91、S92＊、S93、S94、S316                      |    8 |
| 前端             | 8.3  | S96、S97、S98、S99、S100、S101＊、S105、S292、S306、S319、S320 |   11 |
| 前端             | 8.5  | S108、S109、S110＊、S111、S113＊、S318                         |    6 |
| 前端             | 8.6  | S114、S115                                                     |    2 |
| 前端             | 9.1  | S73、S74、S75＊、S76、S78、S79、S80、S322                      |    8 |
| 前端             | 9.2  | S37、S71、S72、S77、S145                                       |    5 |
| 前端             | 9.3  | S89＊、S301、S302、S310、S312、S317＊、S321＊、S323            |    8 |
| E2E              | 10.2 | S83、S84、S86                                                  |    3 |
| E2E              | 10.3 | S95、S104、S290、S298、S307、S373                              |    6 |
| E2E              | 10.4 | S107                                                           |    1 |
| E2E              | 10.5 | S106、S146＊、S385                                             |    3 |

剩下的由誰驗：

| 編號                      | 剩下的               | 接手        |
| :------------------------ | :------------------- | :---------- |
| S75、S89、S92、S102、S103 | 按下送出被擋與提示   | #1317       |
| S110、S146、S317、S321    | 送得出去，存下的值   | #1317       |
| S133、S135                | 輸入是對話串的畫面   | #1318       |
| S101                      | 一致性計算；差異比對 | #784；#1229 |
| S113                      | 前後兩筆的差異       | #1351       |

不計入 75 條、一起驗的：S01 的作答（10.6）、S05 缺少必要內容的畫面（9.4，按下送出仍由 #1317 驗）、03-02-S254 的預填那一部分（4.1）。

## Workflow follow-up

- `acceptance-verifier` 覆蓋 75 條：62 條完整、13 條「部分驗證」，另記上面三項。兩個量測的數字與 `coverage` 的實測值貼進 `acceptance.md`；`design.md` D9 的三個步驟請維護者在發布前用真的手機試一次；還沒有試就寫進「沒有查到的」，有兩筆時第 2 條要重想。
- `acceptance.md` 的 S385 寫明：產品不收「背景參考欄位有一筆沒有值或是空清單」的任務，也沒有頁面能宣告預填欄位，所以宣告欄位的兩種是由 E2E 的輔助程式直接寫進草稿，不是從畫面做得出來的；E2E 只用一個檔案，兩個檔案由 `BT/integration/task/test_workspace_prefill.py` 證明
- `ops` 更新 `scenario-ledger.json`：62 條與 S01 結清；部分的 13 條指向上面的接手單。
- `ops` 在接手的 issue 加移交清單：
  - #1317：拿掉「還不能儲存」那一句；`use-item-answer.ts` 有整筆答案、`answer-check.ts` 有每一塊的狀態與句子；理由欄與整合時的連帶；草稿讀回來時代替預填；換筆與關頁籤時的保留與提醒；送出時在自己的寫入裡用 `workspace_outputs` 擋設定不完整
  - #1318：拿掉「這一項要在對話串上標記」那一句；對話串與 `DialogueThread`；可摺疊的「原始 JSON（尚未設定對話串欄位）」；S133、S135 的畫面
  - #1319：只讀的樣子見 ui §畫面狀態
  - #1228：同一組控制項，初始值經 `answer-values.ts` 從受審的答案來，不用預填
  - #1280（在 #1317 之後）：彈窗出現時作答控制項不能操作，04-02-S61、S393 以真的控制項驗；右欄在本單只有操作指引的文字
  - #1351：S113；#1350：自訂答案用同一組控制項；#784、#1229：S101
- 歸檔前 #1279、#1159、#1200、#774 要先歸檔；從主規格重新複製本單改過的條文，`frontend-i18n` 另要對 #1200 的版本。
- 之後替 `task` 加欄位的單：`BT/integration/test_dataset_migration.py` 的 `test_the_revision_goes_down_and_up_again_without_datasets`、`test_the_upgrade_clears_the_rounds_of_the_stand_in`，與 `test_task_current_cycle_migration.py` 的 `test_existing_tasks_point_at_their_cycle_after_the_upgrade`、`test_stepping_down_with_rows_drops_only_the_column_and_up_fills_it_again`、`test_both_directions_run_in_one_transaction_with_rows` 會失敗，因為它們以現在的 model 讀寫較舊的版本；改用 `BT/integration/revision_rows.py` 的 `write_rows`，讀取時點名欄位。
- 替 `users` 加欄位時，`test_task_current_cycle_migration.py` 與 `test_task_creation_migration.py` 可能也一樣（經 `add_user`，沒有試過）。
- `ops` 更新 `docs/specs/` 的 03、04 模組索引裡 03-02、04-02 的實作進度。
- PR 本文列出 ui §待維護者確認（W1 到 W15）、補寫的文字，與 `clarification.md` 的二十題。
