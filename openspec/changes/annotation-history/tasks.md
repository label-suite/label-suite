# Tasks

落地標記歷程的寫入、讀取、只能追加的保護，以及登入紀錄清除的引用檢查（issue #774）。本單不擁有任何規格頁的驗收標準列，沒有畫面與端點。

依據：行為看 `specs/`；做法看 [design.md](./design.md)（下文「D」）與 [system-design.md](./system-design.md)（「sd」）；介面看 [api-contract.md](./api-contract.md)（「ac」）；裁定看 [clarification.md](./clarification.md)。

## 先看這裡

2026-12-23 對過 `b3c9d8b08`（#773 已合併、#1200 已完成）的程式：下面提到的既有檔案、函式、表與約束都在，標「新增」的都還沒有。

| 可以同時做                                             | 為什麼                                                                        |
| :----------------------------------------------------- | :---------------------------------------------------------------------------- |
| 群組 2 與群組 3，等群組 1 做完                         | 沒有共用的檔案                                                                |
| 6.1 與群組 4、5 不行                                   | 都改 `repository/history.py`                                                  |
| 整張單與 #1279（pull request 1378）可以，不同 worktree | 只在下一張表的檔案相遇，沒有一邊等另一邊                                      |
| 整張單排在 #1159 之後                                  | 兩張都改 `output_settings.py`、`output_settings_parts.py`；2.2 以它的結果為底 |

**要用機器的**：沒有一個 task 量時間，5.2 只數查詢次數與看查詢計畫，機器忙也做得準。吃機器的是「全套」：1.4、2.4、3.4、4.2、5.4、6.4、7.3。一次只跑一個，先向主 session 拿機器的鎖；其他 task 只跑自己列出的檔案。

**和 #1279 相遇的地方**：

| 檔案                                                          | #1279 做了什麼                                                                                      | 本單                                                                                         |
| :------------------------------------------------------------ | :-------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------- |
| `backend/tests/lint/test_answer_isolation_paths.py`（它新增） | 讀內容的檔案都要列在 `critical-coverage.json`；它認的欄位沒有歷程的快照                             | 讓它也認 `result_snapshot` 與整列的 `AnnotationHistoryEvent`（7.2）                          |
| `critical-coverage.json`                                      | 加「答案隔離」一項，每一項分支涵蓋率 90% 以上                                                       | 列進歷程的檔案（7.2）                                                                        |
| `backend/tests/lint/test_annotation_list_readers.py`          | 改成從兩頁的入口跟著 import 一路查；不得碰到 `AnnotationWorkRepository`、整個執行的進度、資料集模組 | 不改它。清單之後會用 `HistoryReader`（#1338），所以讀取這一路現在就不得 import 那幾樣（5.1） |
| `service/__init__.py`、`backend-modules.mdx`、字典、ER 的說明 | 各加自己的                                                                                          | 只加本單的；後合併的兩邊都留                                                                 |

共同約定：

- **開工時**再併一次 `origin/main`（#1200、#1159 應已合併），以合併後的內容為底，只加本單的部分。
- **先紅後綠**：每個 task 先寫失敗的測試，確認失敗的原因是行為還沒做，再實作到通過；測試與實作同一個 task 交付。只搬程式、不改行為的 task 以既有測試保持通過為準。
- **路徑**相對於 repo 根目錄；沒寫全名的後端程式在 `backend/app/modules/task/`。後端指令在 `backend/` 執行。Python 用 `uv`，JavaScript 用 `pnpm`；不新增套件。
- **測試**：integration 一律兩種資料庫都跑；測試名稱或 docstring 寫 spec 的 Scenario 名稱。**不得**在前綴標 `[04-02-S…]` 這類驗收 ID：那些列屬於後面的單。只在 SQLite 有意義的測試自己開一個 `tmp_path` 的 SQLite 檔，兩輪都執行，不得在 PostgreSQL 那一輪略過（CI 要求 0 skipped）；只在 PostgreSQL 有意義的可以在 SQLite 那一輪略過。檔案太長時照主題再拆，不放寬行數上限。
- **弄壞的既有測試在同一個 task 裡改**（D10）。
- **後端全套檢查**（每個群組最後一個 task 跑，寫作「全套」）：
  1. `uv run pytest -m 'not redis and not lint'`（SQLite）
  2. `TEST_DATABASE_URL=postgresql+asyncpg://… uv run pytest -m 'not redis and not lint'`，0 skipped
  3. `uv run ruff check . && uv run ruff format --check .`、`uv run mypy --strict app tests/support`
  4. `uv run lint-imports`、`uv run pytest -m lint -p no:xdist tests/lint`
  5. 重新產生 `backend/openapi.json`（`uv run python -m app.scripts.export_openapi`）與前端型別（repo 根目錄 `pnpm --filter frontend api:generate`），`git status --porcelain` 在 `backend/openapi.json`、`docs/diagrams/architecture/api.openapi.json`、`frontend/src/api/generated` 都沒有輸出，和 `api-contract.md` 的「本次無 API 變更」一致
  6. `pnpm check:specs`；動到 `docs/` 時加 `pnpm check:er`、`pnpm exec notecraftapp build docs --rebuild`
- 每個群組完成就提交一次。順序是 1 →（2 與 3 可同時）→ 4 → 5 → 6 → 7；2 與 3 沒有共用的檔案。群組 2、3 同時做時，2.4 與 3.4 等兩邊都寫完再跑，由主 session 依序提交。

## 1. 資料庫：耗時的組合、索引與只能追加

- [x] 1.1 把 `backend/tests/integration/conftest.py` 的 `_triggers_lifted` 搬到 `backend/tests/support/protected_tables.py`、改名 `triggers_lifted`，原本的三個使用處（`users`、`audit_events`、資料集四張表）改用它；`_delete_tasks_and_datasets` 與 `backend/tests/integration/task/conftest.py` 的 `_reset` 清 `AnnotationHistoryEvent` 時包在它裡面。先寫 `backend/tests/integration/test_protected_tables.py`：清除之後觸發器還在；拿掉觸發器是交易裡的第一個動作、中途失敗時，資料與觸發器都回來，兩種資料庫都驗（先看到現在的寫法在 SQLite 失敗，再加上明白送出的 `BEGIN`）；表沒有觸發器時也能清。驗證：該檔與 `backend/tests/integration/test_audit_retention.py`、`integration/dataset/`、`integration/account/test_account_retention.py` 在兩種資料庫通過，其餘由 1.4 證明（D8；clarification R4、M3；sd §測試怎麼清資料） [@dba]
- [x] 1.2 新增 revision（`backend/alembic/versions/<日期>_<revision>_protect_annotation_history.py`，接 `a7d3e5f1b208`）並改 `models/history_events.py`：拿掉成對的 CHECK、加 `ix_annotation_history_event_account_session_id`、加兩種資料庫的觸發器；升版與降版照 sd §Migration，docstring 寫明 B5 的例外理由與降版會拒絕的情況。先寫失敗的測試：
  - `backend/tests/integration/test_annotation_history_migration.py`：「有事件時升版只改這三件事」「起算時間與耗時的四種組合都存得下」「成對的事件可以降版再升版」「有未知耗時的事件時降版被拒絕」
  - `backend/tests/integration/test_annotation_history_migration_resume.py`（自己的 SQLite 檔）：「升版中斷後重跑」「降版中斷後重跑」，各三個中斷點
  - `backend/tests/integration/task/test_history_append_only.py`：「SQLite 拒絕修改與刪除」「PostgreSQL 拒絕修改、刪除與清空」；SQLite 的取代式新增含只沿用 `rowid`、其他鍵都是新的那一種，先看它在少了 `rowid = NEW.rowid` 時換掉舊事件

  同一個 task 改會因此失敗的既有測試：`integration/task/conftest.py` 與 `integration/test_annotation_work_migration.py` 的 `work_engine`、`integration/test_trial_iaa_result_migration.py` 的 `iaa_engine`（降版前先清歷程）；`integration/test_annotation_exclusion_migration.py`（唯一寫死 head 的）與 `integration/test_task_creation_migration.py` 的 `chain`；`unit/task/test_annotation_work_models.py`、`integration/task/test_annotation_work_schema.py` 的名稱清單；`unit/test_check_constraints_match_migrations.py` 的歷程表（`ANNOTATION_WORK_TABLES`）。驗證：上列各檔在兩種資料庫通過，其餘由 1.4 證明；`uv run alembic heads` 只有一個（D5、D8、D10；clarification M1、M5；spec `database-migration`、`annotation-history`「歷程事件只能追加」） [@dba]

- [x] 1.3 依實作校正 `docs/diagrams/architecture/data-table-dictionary.mdx` 與 `database-schema.er.json`：歷程表原有的已落地標記保留，另寫明這次 revision 落地了哪三件事，拿掉這三件事的「規劃」字樣；決策紀錄那一列同步。寫入者、讀取者的「規劃」留給 4.2、5.3。驗證：`pnpm check:er`、`pnpm check:specs` 通過 [@dba]
- [ ] 1.4 跑「全套」，回報兩種資料庫的 pytest 摘要與 skipped 數 [@dba]

## 2. 作答的形狀（可與群組 3 同時）

- [ ] 2.1 核對字典 `annotation_record` 的「`answer_payload` 的結構」、它在決策紀錄的那一列與 `database-schema.er.json` 的 `answer_payload` 說明：規劃階段已帶入，這裡不改寫。和 `a220b2549` 現在只差「只有空白也算沒填」那一格（2026-12-23 比過）；併入 #1279、#1159 之後五種形狀、「看誰寫入」（含只有空白的理由也算沒填）、「維度齊不齊」、碼位單位與合併鍵都還在；和規劃提交 `a220b2549` 的同一節比對，只准多那一格，有別的差異就停下回報。驗證：比對的結果如上，`pnpm check:er`、`pnpm check:specs` 通過（D7；clarification R1、R3、M11） [@dba]
- [ ] 2.2 在 `output_types.json` 的每一種加 `presentation`（標籤、評分、範圍、關係、文字之一）與 `answer_rules`（`max_paths`、`positions_required`、`overlap_setting`，哪一種形狀收哪幾項照 D7 的表），由 `output_types.py` 載入時檢查；`overlap_setting` 指的欄位要是那一種輸出類型在 `output_settings.json` 宣告的布林欄位，由 `OutputSettingsCatalog` 載入時檢查；檢查寫成可以檢查任何「值是設定欄位名」項目的一個函式，**放 `output_settings_parts.py`**：`output_settings.py` 已經 398 行，上限 400，只加呼叫它的那一行（#1159 會先搬走一段，以搬完的為準）。先寫失敗的測試：`backend/tests/unit/task/test_output_types.py`（缺欄、不認得的形狀、那種形狀不收的項目、少一項、以平台沒有的 `probe_output` 登錄成每一種形狀）、新檔 `backend/tests/unit/task/test_output_settings_answer_rules.py`（欄位不存在、欄位不是布林；`test_output_settings.py` 已 387 行，不加案例）。同一個 task 替自己組目錄的既有測試補上兩欄，值取自一個共用常數（新檔 `backend/tests/support/output_entries.py`），不各寫一份：`backend/tests/support/iaa.py`、`unit/task/` 的 `test_output_settings.py`、`test_creation_options.py`、`test_iaa_calculators.py`、`test_agreement_targets.py`、`test_task_settings_resets.py`、`integration/task/` 的 `test_task_overview_agreement.py`、`test_task_creation_options_isolation.py`、`test_task_output_type_catalog.py`。`support/agreement.py` 與 #1200 的 `integration/task/test_task_dataset_update_kinds.py` 從正式的檔案複製，不必改，要照樣通過。驗證：上列各檔、`node --test scripts/tests/sample-tasks.test.mjs`（它也讀 `output_types.json`）與 `backend/tests/unit/test_size_limits.py` 通過，`getTaskOutputTypeCatalog` 的回應沒有新欄位（D7；spec `annotation-answer-format`「每種輸出類型都登錄呈現方式與作答規則」的前兩個 Scenario；`AGENTS.md` Hard Rule 5） [@backend-developer]
  - 已隨 2.3 做完：`output_types.json` 八種都登錄、`answer_formats.py` 的規則表與載入檢查、`backend/tests/unit/task/test_answer_formats.py`、共用常數 `backend/tests/support/output_entries.py`
  - 等 #1159：`answer_formats.py` 的 `_is_unregistered` 拿掉（兩欄都沒寫也要起不來，連同上列自己組目錄的測試補欄位）、`overlap_setting` 對照設定欄位的檢查與 `test_output_settings_answer_rules.py`
- [x] 2.3 新增 `answer_values.py`，介面照 ac §檢查作答的形狀：`check_answer_payload` 一次回全部錯誤（`AnswerProblem` 的代碼與位置），五種形狀讀出的型別，四個參數 `bypass_reason_required`、`empty_lists_allowed`、`draft`、`expected_dimensions` 都沒有預設值；純函式 `dimension_names(config)` 只看 `output_settings.json` 宣告為 `dimension`、`dimension_list` 的欄位。形狀、鍵名、碼位與合併鍵照 2.1 的字典，每種輸出類型的差別只看 2.2 的目錄，不看名稱；不讀資料庫。先寫案例檔 `backend/tests/contracts/answer_value_cases.json` 與失敗的 `backend/tests/unit/task/test_answer_values.py`。案例檔三組：
  - 整筆作答，每一例有四個參數與預期的錯誤清單（代碼與位置，空的就是通過）：五種形狀各自的正確作答；維度叫 `split`、標籤叫 `gold` 通過；多一個鍵、少一個鍵、`null` 位置、只有起點、`end` 等於 `start`、合併鍵重複、單一標籤有兩條路徑、序列標註沒有位置都拒絕；「無法判定而理由是空字串」「無法判定而理由只有空白」與「清單是空的」在標記員提交時拒絕，在草稿與定案時通過；維度剛好通過、順序不同也通過、缺一個與多一個（valence、arousal 再加 dominance）都拒絕；草稿缺維度通過，一個都沒填時 `value` 是 `null` 通過；不給維度名稱時只有一個維度通過；維度的值是 `null`、空的 `scores` 不論哪一種都拒絕
  - 兩筆算不算同一筆：同樣文字在兩則發言、配對的兩段同起訖是不同筆；起訖與類型相同是同一筆；只有關係觸發詞沒有位置
  - 文字、碼位位置與對應的 UTF-16 位置，含「😀台積電」的 1、4 與 2、5，給前端的換算用

  `dimension_names` 另測單一維度、多個維度、完全沒有維度的設定，與測試用的輸出類型宣告維度欄位；`probe_output` 登錄成五種呈現方式各檢查一份正確與一份不合的。五個代碼各至少一例，另有好幾處錯誤一次列出、錯誤裡找不到標記字串。驗證：案例全部通過，`mypy --strict` 通過（D7；spec `annotation-answer-format` 前六條與「平台沒有的輸出類型照登錄檢查」；clarification R1、M11、M13；sd §快照用哪一種寬嚴） [@backend-developer]

- [ ] 2.4 跑「全套」，回報摘要 [@backend-developer]

## 3. 型別與純規則（可與群組 2 同時）

- [x] 3.1 新增 `history_types.py`（`HistoryWrite`、`HistoryItem`、`WorkTiming`、`HistoryEntryError`、三層回傳型別、`HistoryActor`、`ShownTiming`、`UnitActivity` 兩層、`TotalTime`，照 ac §給後面的單）與 `round_reveal.py`。先寫失敗的 `backend/tests/unit/task/test_history_types.py`（事件列的型別沒有內容、耗時、來源識別與操作者序號的欄位；`WorkTiming` 沒有「不給起算時間」的選項）與 `test_round_reveal.py`（揭露的三個 Scenario）。驗證：兩檔通過、`mypy --strict` 通過（D2、D5） [@backend-developer]
- [x] 3.2 新增 `history_visibility.py`：`HistoryLevel`、`HistoryViewer`、`UnitFacts`、`EventFacts`、`ReviewStanding`、`HistoryUse`、`level_for`；`use` 與 `own_work_settled` 都沒有預設值。先寫失敗的 `backend/tests/unit/task/test_history_visibility.py`：sd §級別 的每一列，system-analysis 的 A1–A7、R1–R4、J1–J5、L1–L3、A8、O1–O3 逐格各有「拿得到」與「拿不到」；另一檔 `test_history_visibility_combinations.py` 跑「全部組合都不會因為少知道而看到更多」。驗證：兩檔通過（D1、D3；spec「缺少事實時給得最少」「說不出是哪一回合時當成還沒揭露」；clarification M8、M9） [@backend-developer]
- [x] 3.3 新增 `history_activity.py`。先寫失敗的 `backend/tests/unit/task/test_history_activity.py`：最新一筆與同時間的先後、145 秒、同一個帳號兩個角色取最大、同一個單位兩筆已送出、一筆未知整個未知、全部沒有是「沒有紀錄」、四種組合讀成三種狀態。驗證：同檔通過（D5） [@backend-developer]
- [ ] 3.4 跑「全套」，回報摘要 [@backend-developer]

## 4. 寫入

- [x] 4.1 新增 `repository/history.py` 寫入要用的部分（`lock_units`、`last_event_nos` 與新增）（讀名額時一併讀操作者成員身分的角色；有快照時自己讀那次執行凍結的設定，以 `dimension_names` 取維度名稱交給 `expected_dimensions`，呼叫端不傳；沒有快照時不多這一次查詢）和 `service/history_writer.py` 的 `record_history`，由 `service/__init__.py` 匯出；`HistoryRepository` 不從 `repository/__init__.py` 匯出。先寫失敗的測試：
  - `backend/tests/unit/task/test_history_write_checks.py`：spec「動作只有八種而且要符合任務角色」「答案有變就一定留快照」（含改過答案的無法裁決，D6）「快照只能是作答」「理由一定寫入且輸出類型照動作填」「每一次動作都記起算時間且耗時只在第一筆」的每一種拒絕，含例外收尾與已排除沒有輸出類型；「採用沒填理由的無法判定時成立」「逐項採用後什麼都不剩時成立」「標記員送出無法判定卻沒有理由時拒絕」與「標記員送出空的清單時拒絕」；快照的正確作答讀案例檔
  - `backend/tests/integration/task/test_history_writer.py`：「一次送出的多筆事件一起成立或一起退回」「改過再送是第二筆已送出」的兩筆事件、順序與快照、「量不到時是未知而不是推估值」存成只有起算時間、「單位不屬於這個任務時拒絕」「成員身分和角色不符時拒絕」（原因是 `actor_role`）、R1 的兩例寫入後讀回相同、「評分的快照缺維度時拒絕」以真的凍結設定驗（同時是 spec `annotation-answer-format`「單一爭議項的定案值」裡快照被拒絕的那一半）、有快照才多一次讀設定的查詢、耗時只在第一筆、來源放進動作對應的欄位、登入紀錄不確定時是空的、錯誤與日誌不含標記字串
  - `backend/tests/integration/task/test_history_writer_race.py`：「同時寫同一個單位時順序不重複」，PostgreSQL 用兩條真的連線

  驗證：三檔在兩種資料庫通過（D1、D5、D6、D7；clarification R1、R5、R7、M6、M7；sd §寫入） [@backend-developer]

- [ ] 4.2 依實作校正 `docs/diagrams/architecture/backend-modules.mdx` §標記歷程 的寫入部分、輸出類型清單的說明（多兩項登錄與 `answer_values.py`）與字典的寫入者，拿掉已落地的「規劃」字樣；跑「全套」，回報摘要 [@backend-developer]

## 5. 讀取

- [x] 5.1 有效資格沿用 `TaskMembershipRepository.active_id`，名額的狀態沿用 `repository/slot_states.py` 的 `join_slot_state`、`slot_state`；在 `repository/history.py` 加讀取的查詢（同一句帶出檢視者帳號在同一筆的標記名額），新增 `service/history_reader.py`（`HistoryReader`、`ReviewStandingSource`、`NoReviewStandings`、`REVIEW_STANDINGS`），由 `service/__init__.py` 匯出。這兩個讀取的檔案不得 import `AnnotationWorkRepository`、`run_progress`、`run_progress_reader` 與 `app.modules.dataset`，因為標記清單之後會經過它們。名額接事件只比 `(run_id, assignment_id)`，不加 `task_id`：PostgreSQL 對剛發布的執行還沒有統計時，多比任務會掃過整個任務（#773 遇過）。先寫準備資料 `backend/tests/support/history.py`（事件、記號字串、測試用的審核事實；已送出的單位同時寫標記紀錄，因為 `slot_state` 看的是紀錄、不是事件；結束時必清歷程）與失敗的測試：
  - `backend/tests/integration/task/test_history_reader_access.py`：有效資格、作用角色、別的回合、還沒送出的判斷、停用的操作者、刪除的帳號
  - `test_history_reader_annotator.py`、`test_history_reader_reviewer.py`、`test_history_reader_arbiter.py`、`test_history_reader_leader.py`（同一個目錄）：spec 逐格的「拿得到」與「不在輸出裡」；後者把結果序列化成 JSON，搜尋記號與欄位名稱
  - `test_history_reader_own_work.py`（同一個目錄）：「自己還沒送出標記時看不到同一筆的歷程」的四個 Scenario，標記員與審核員是同一個帳號的兩列成員資格
  - `test_history_reader_output.py`：由新到舊、同一時間依單位、單位內後寫的在前、事件識別碼排序、不留痕跡、來源識別與序號（含同名的兩個人、同一個人用審核員與專案負責人兩個角色）、讀內容的那一句 SQL 的參數沒有看不到的事件、不傳審核事實時得到最少

  審核事實一律由建構子傳入，不替換模組裡的物件。驗證：全部在兩種資料庫通過（D2、D3；clarification R6、R9、M2、M4、M9；sd §`timeline`、§權限檢查點） [@backend-developer]

- [x] 5.2 加 `HistoryReader.activity`。先寫失敗的 `backend/tests/integration/task/test_history_activity.py`（「看不到的事件不改變最後活動時間」、「改過再送是第二筆已送出」的最後動作與時間、「清單與歷程的結論相同」含不在這一頁的另一個單位、「標記員的清單只算自己的動作」的兩個 Scenario、「審核員的清單仍有動作與時間」含處置例外的專案負責人沒有結果、「送出自己的標記之後照常看得到」的累計耗時、「一筆都看不到的單位沒有結果」「其他人的結果沒有累計」「超過一百個時拒絕」）與 `test_history_activity_volume.py`（20 與 100 個單位的查詢次數相同，兩種資料庫的查詢計畫都沒有掃描整張歷程表；用批次寫入的大量名額與事件，PostgreSQL 在 `ANALYZE` 之前與之後各看一次）。驗證：兩檔在兩種資料庫通過（D3、D11、D12；clarification M6、M8、M9；sd §`activity`） [@backend-developer]
- [x] 5.3 新增 `backend/tests/support/history_access_check.py` 與 `backend/tests/lint/test_history_access.py`：四條規則各先寫一段會失敗的樣本，再讓整個 `app/` 通過。依實作校正 `backend-modules.mdx` §標記歷程 的讀取部分、類別圖與字典的讀取權限，拿掉已落地的「規劃」字樣；「標記結果」用途維持寫成還沒有。驗證：四段樣本各自失敗在對的規則與行，`app/` 沒有違規（D3、D4；spec「歷程只有一個寫入入口與一個讀取出口」） [@backend-developer]
- [ ] 5.4 跑「全套」，回報摘要 [@backend-developer]

## 6. 登入紀錄的清除

- [x] 6.1 在 `repository/history.py` 加同步的 `referenced_sessions`，新增 `service/history_session_references.py`；在 `backend/app/modules/account/` 新增 `service/session_references.py`（Protocol、`CombinedSessionReferences`、`load_session_references`），改 `service/retention.py`（刪 `NoSessionReferences`，`purge_login_sessions(references)` 必填）與 `tasks.py`；在 `backend/app/worker.py` 登記 `SESSION_REFERENCE_SOURCES`。五處同一個 task，因為分開提交時每日清除會失敗。先寫失敗的測試：
  - `backend/tests/integration/account/test_account_retention_references.py`：以真的歷程事件驗「每日清除對被引用與沒被引用的登入紀錄各走各的」「任何一個來源引用就保留」「沒有登記引用來源時什麼都不刪」「查詢引用失敗時那一批什麼都不動」；清掉來源之後經 `HistoryReader` 讀同一筆，驗「登入來源清掉後耗時不變」；另經真正的 `app.worker` 執行一次（子行程）
  - `backend/tests/unit/test_worker_assembly.py`：來源的字串都載入得到，而 import `app.worker` 仍不載入業務模組

  同一個 task 改 `integration/account/test_account_retention.py`（`references` 改傳給方法，預設 `ReferencedSessions([])`）與 `test_account_retention_tasks.py`（fixture 登記來源）。驗證：兩種資料庫通過，`uv run lint-imports` 通過且沒有新增 `ignore_imports`（D9；spec `account-retention`） [@backend-developer]

- [x] 6.2 依實作校正 `backend-modules.mdx` 的 §account、§每日排程、§標記作業資料、§已知限制，拿掉這一段的「規劃」字樣；`account-retention` 的說明與程式一致 [@backend-developer]
- [x] 6.3 改 `docs/deployment/privacy-policy-template.mdx` §規格已定但平台尚未收集的個資 的「被標記作業引用的登入紀錄」那一列：引用檢查已經接上，被引用的只清來源；還沒有功能寫入標記歷程，所以那一列留在這張表。驗證：全 repo 搜尋不到「目前排程沒有接上引用檢查」，`pnpm check:specs` 與文件站建置通過 [@technical-writer]
- [ ] 6.4 跑「全套」，回報摘要 [@backend-developer]

## 7. 併入 main 與最後的核對

- [ ] 7.1 併入 `origin/main`；有新的 revision 時，把 1.2 的 `down_revision`（與檔頭的 `Revises`）改成當時唯一的 head，一起改指名前一版的測試；清資料的名單補上新來的表，新來的觸發器也用 `triggers_lifted` 清；字典與 ER 的衝突兩邊的決策紀錄都保留，定義作答形狀的那一節只有一份。驗證：`uv run alembic heads` 只有一個；從空資料庫升到最新、降回 `main` 原本的 head、再升，在兩種資料庫通過；`pnpm check:er` 通過（design §合併順序） [@dba]
- [ ] 7.2 答案隔離的名單。`main` 已有 #1279 時：先寫失敗的測試，`backend/tests/lint/test_answer_isolation_paths.py` 的 `COLUMNS` 加 `result_snapshot`、`ROWS` 加 `AnnotationHistoryEvent`，看它指出沒有列的檔案；再把它指出的檔案與 `backend/app/modules/task/history_visibility.py`、`backend/app/modules/task/service/history_reader.py` 列進 `critical-coverage.json` 的「答案隔離」，每一個分支涵蓋率 90% 以上。`main` 還沒有 #1279 時不做，在 pull request 1378 留言列出這幾項，由它併入 `main` 時加。驗證：該檔與 `test_annotation_list_readers.py`、`node --test scripts/tests/check-critical-coverage.test.mjs`；做的是哪一種寫進 PR（`AGENTS.md` Hard Rule 6；等 7.1） [@backend-developer]
- [ ] 7.3 併入之後重跑「全套」，並證明契約零差異：`git diff --exit-code origin/main -- backend/openapi.json docs/diagrams/architecture/api.openapi.json frontend/src/api/generated` 沒有輸出，重新產生之後 `git status --porcelain` 在這三處也沒有輸出；回報指令與 pytest 摘要（spec「本能力不新增端點也不改既有回應」） [@backend-developer]
