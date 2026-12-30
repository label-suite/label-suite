# Tasks

依據：行為看 `specs/`，選擇看 [design.md](./design.md)（下稱 D），做法看 [system-design.md](./system-design.md)（下稱 sd），欄位看 [api-contract.md](./api-contract.md)（下稱 ac），畫面看 [ui-design.md](./ui-design.md)（下稱 ui）。**標「乙」的都不做**（#1517）。

## 怎麼分工

| 線   | 群組   | 只改這些                                                                                                                                       | 什麼時候開始            |
| :--- | :----- | :--------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------- |
| 前置 | 1      | 六份常駐文件；契約：`backend/`、`openapi.json`、`frontend/src/api/generated/`，與前端測試資料補欄位；1.7 的 `style-map.json` 與 `ui-design.md` | **#1479 合併之後**      |
| 後端 | 2 到 5 | `backend/`、`docs/diagrams/`（`frontend-routes.mdx` 除外）、`scripts/`、`critical-coverage.json` 的後端清單                                    | 群組 1 之後，依序       |
|      | 6      | 關卡，不改功能                                                                                                                                 | 群組 5 之後             |
| 前端 | 7      | `frontend/src/`（`api/generated/` 除外）、`frontend-routes.mdx`、`critical-coverage.json` 的前端清單                                           | 關卡 6.1 通過之後，依序 |
|      | 8      | 關卡，不改功能                                                                                                                                 | 群組 7 之後             |
| 前端 | 9      | `e2e/`、本 change 的 `style-map.json` 與 `ui-design.md` 的例外                                                                                 | 關卡 8.1 通過之後       |
|      | 10     | 不改功能，只檢查                                                                                                                               | 全部完成後              |

**共用層**是 `frontend/src/components/ruling/`、`frontend/src/lib/final-answer.ts` 與語言檔。群組 7 進行時，別的 worktree 不能有單改 `frontend/src/components/`、`frontend/src/lib/`、`frontend/src/app/` 或這個工作區。

一個 worktree，**同時只有一位**，照編號做。以路徑 `git add`，不用 `git stash`。每個 task 的檢查通過就提交一次。前端發現契約要改時停下來，由後端改完、提交，前端再接。

共同約定：

- **路徑**：`TK/` 是 `backend/app/modules/task/`，`BT/` 是 `backend/tests/`，`IT/` 是 `backend/tests/integration/task/`，`AW/` 是 `frontend/src/features/annotation/annotation-workspace/`，`RV/` 是 `AW/review/`，`RA/` 是 `RV/arbitration/`，`RL/` 是 `frontend/src/components/ruling/`，`APP/` 是 `frontend/src/app/`。語言檔在 `frontend/src/lib/i18n/locales/{zh-TW,en}/`，字面照 specs 與 ui §字面
- **TDD**：先寫失敗的測試，確認紅燈是因為行為還沒做，再實作。同一個 task 交付測試與實作；每次提交之後分支上沒有紅的測試
- **編號**：寫在測試標題的開頭（`[04-02-S<n>]`），一個編號只由一個 task 的一則測試主責，見最後的對照表。前面的單標過、這次才驗完剩下一半的，把標記移過來，原來的測試留著、只拿掉編號。補充的測試只寫 Scenario 名稱
- **兩輪**：`cd backend && uv run pytest -n 2 <檔案>` 與 `cd backend && TEST_DATABASE_URL=postgresql+asyncpg://... uv run pytest -n 2 <檔案>`（本機 `docker run postgres:16`，用自己的埠），PostgreSQL 那一輪 0 skipped
- **後端檢查**：`cd backend && uv run ruff check . && uv run ruff format --check . && uv run mypy --strict app tests/support && uv run lint-imports && uv run pytest -m lint -p no:xdist tests/lint && uv run pytest tests/unit/test_size_limits.py`
- **前端檢查**：`pnpm --filter frontend lint && pnpm --filter frontend typecheck && pnpm --filter frontend build && node scripts/check-component-reuse.mjs`
- **跑指定的前端測試**：`cd frontend && pnpm exec vitest run --maxWorkers=2 <檔案>`
- **標記員與審核卡沒有變**：改到共用檔案的前端 task 另跑 `src/features/annotation` 與 `src/app/annotation-workspace-page*.test.tsx`，標記員與送出審核的斷言一條都不改
- **E2E 用自己的埠，一次一個檔案**：`E2E_BASE_URL=http://localhost:5350 E2E_API_URL=http://localhost:8350 pnpm --filter e2e exec playwright test --trace=off <檔案>`，先確認沒有人用。寄信的替身固定在 4319，別的 worktree 正在跑 E2E 時等它結束
- **契約零差異**：`pnpm api:sync` 之後 `git status --porcelain -- backend/openapi.json docs/diagrams/architecture/api.openapi.json frontend/src/api/generated` 沒有輸出
- **完整的測試只在 CI 跑**，本機只跑 task 列出的檔案。**二十萬筆只在 GitHub 的主機上量**
- 需要二十萬列的測試也只在 CI 跑；本機跑同一份測試的小資料
- 二十萬筆的查詢（sd §花多少）：**逐個單位問的只看索引上的一列；數整次執行的用完整外部合併，兩邊各走一次（`beside_exclusions`）；不用 `NOT EXISTS`**，表很小時會為每一個單位讀一遍。已知執行時不另外比對任務；條件寫出完整的鍵；部分索引的條件用 `app.core.db.constant` 寫進句子；不經 `OR` 合併兩個順位
- 讀內容的檔案寫好的那個 task 就加進 `critical-coverage.json` 的 `answer-isolation`
- 假資料的記號用 `CANARY-` 開頭

## 1. 前置與契約

- [x] 1.1 #1479 合併之後併入最新的 `origin/main`，看 `03d67d200` 之後多了什麼；**不同就停下回報，不自己轉接**。2026-12-30 已對過、只要確認沒有再變的：(1) `openspec/specs/` 有 `review-submission`、`review-result`、`review-task-summary`，MODIFIED 只差本單改的字，嚴格驗證沒有任何提示；(2) 04-02-S484 與 #1519 的條文、N1 到 N3 維護者看過、#1513 已合併；(3) `ClosingActionRunner.run` 的 `replay` 在問執行之前、`lock_for_review`、`touch_membership`、`reviewed_answer`、`compare`、`remaining`、`next_actionable`、`ReviewActionableReader.read`、`state_counts`、`beside_exclusions`、`not_excluded`、`conflict_chain`、`SentReviewReader`、`record_history`；(4) 端點 98 個；(5) `cd backend && uv run alembic heads` 只有一個。還要決定的：#1258 合併了沒有，03-03-S253 由誰接（`proposal.md` §依賴與合併）。結果寫進 issue #1350 [@backend-developer]
- [x] 1.2 規劃資料表：`docs/diagrams/architecture/data-table-dictionary.mdx` 與 `database-schema.er.json` 照 sd §資料模型異動 改甲的四張表，標為規劃；`item_key` 的編碼定為 `answer_diff` 的那一個字串；`annotation_exception_resolution` 只把 #1350（字典）與 #781（ER）改成 #1517，欄位留給那一張；欄位的總數與 `data-field-inventory.mdx` 的欄數一起對。驗證：`pnpm check:er`；`pnpm check:specs`（等 1.1） [@dba]
- [x] 1.3 規劃後端的三份：`docs/diagrams/architecture/backend-modules.mdx`（sd §常駐文件異動 的各節）、`error-codes.mdx`（五個 `ARBITRATION_*`）、`endpoint-authorization.mdx`（一列與讀單位多給什麼），標為規劃。`run_progress_reader.py`、`test_account_retention.py`、`openspec/specs/account-retention/spec.md` 裡還指到 #781 的說明改成現在的單。驗證：`pnpm check:specs`；`git grep -n '#781' backend openspec/specs/account-retention` 沒有過時的（等 1.2） [@backend-developer]
- [x] 1.4 規劃 `docs/diagrams/architecture/frontend-routes.mdx`：`AnnotationWorkspacePage` 加仲裁與只能看的版面，標為規劃；`role=project_leader` 留給 #1517。驗證：`pnpm check:specs`（等 1.3） [@frontend-developer]
- [x] 1.5 端點與欄位：`TK/schemas/arbitration.py`、`TK/router/arbitration.py` 的 `update_review_arbitration`（授權之後才讀 body，上限 5 MiB）、`TK/schemas/review_workspace.py` 的 `arbitration`、`ruling` 與定稿卡的四個欄位（先 `null` 或空的）、`branch`、`route` 的新值、`TK/errors.py` 的五個碼與兩種語言的訊息；service 先只丟 `NotFoundError`。`frontend/nginx.conf` 的 6m 路徑加上 `review-arbitration`。先寫失敗的 `BT/unit/task/test_arbitration_schemas.py`（欄位名單、500 字、`null` 的選擇）、`BT/unit/task/test_annotation_errors.py`、`IT/test_arbitration_access.py`（`401`、`403`、`404`、`413`、`422` 的形狀）；把 `updateReviewArbitration` 登記進 `BT/support/leak_calls.py`。`pnpm api:sync` 之後，前端型別檢查指出缺欄位的測試資料只補空值。驗證：以上兩輪；契約零差異；「後端檢查」；「前端檢查」（ac；等 1.4） [@backend-developer]
- [x] 1.6 兩邊共用的案例檔 `BT/contracts/final_answer_cases.json`：一例給輸出類型的形狀與設定、標記員與審核員的答案、每一項的選擇，平台給畫面的 `arbitration` 與 `answer`（逐筆關係的 `relationUses` 在內），期望互相衝突的項、最後的答案、會不列入的關係、連帶「無法判定」的類型。平台從原始答案與決策算；瀏覽器只拿得到 `arbitration`、`answer` 與選擇。含每一種形狀、段落與發言、沒有位置的一端、同一個位置兩個實體、全部不見、兩者皆非、S304 與 S472 的例子，以及「無法裁決之前加的實體也算用到」成對的兩例：兩份 `arbitration` 只差 `relationUses`；「整個類型一項裡只有一筆關係不列入」同樣成對；ac 那張表的每一種爭議項形狀至少一例，含關係整個類型採 A、實體逐項與整個類型選兩者皆非、配對與對話串各一。先寫失敗的 `BT/unit/task/test_final_answer_cases.py`：每一份作答都過得了 `check_answer_payload`、每一份 `arbitration` 都合乎回應的 schema、少一種形狀就失敗。重新產生 `openapi.json` 與前端型別並確認與 `api-contract.md` 一致。驗證：該檔；契約零差異；「後端檢查」（D5；等 1.5） [@backend-developer]
- [x] 1.7 量原型：對合併後的 `design/prototype/` 跑 `node scripts/compare-prototype-impl.mjs <map> --prototype-only`，產出本 change 的 `style-map.json`（甲的區塊：仲裁卡、合不起來的說明、會不列入的關係、只能看的卡、橫幅、定稿卡的新段落），在 `ui-design.md` 補重現網址、固定屬性組與例外；前端的 selector 先寫 ui §元件樹 的 `data-testid`。沒有依據的差異停下回報，不自己寫成例外。驗證：`--prototype-only` 結束碼 0；`pnpm check:specs`（等 1.6；群組 7 開始之前完成） [@frontend-developer]

## 2. 遷移

- [x] 2.1 新增 Alembic revision，接在當時唯一的 head 之後：`annotation_arbitration_vote`、`annotation_final_answer` 與它們只能追加的觸發器、`annotation_review_unit` 的兩欄與 CHECK、`annotation_review_submission_revision` 擋住已裁定單位的觸發器、歷程 `snapshot_for_answer_changes` 拿掉 `adjudicated`（SQLite 重建表與觸發器，做法照 `b4e8d1c60a27`）；SQLite 的單位改存著的定義文字，做法照 `b7e2c94d1a60`（Q3）；中斷後可以重跑；有任何票、最後答案、裁定過的單位或沒有快照的仲裁定案時拒絕降版。`TK/models/rulings.py` 新增，`review_units.py`、`history_events.py`、`work_states.py` 同步。先寫失敗的 `BT/integration/test_arbitration_migration.py`：「升到最新後擋得住第二張票」「兩欄要一起有值」「有票時拒絕降版」「前一版的程式改不了已裁定的審核」（直接寫前一版的那兩句，不經這一版的 repository；PostgreSQL 另以兩條連線驗裁定還沒提交時後到的也被擋）、原有的歷程逐筆相同、審核過與有草稿與沒審核過的單位都升降一次、寫完定義之後中斷、存著的定義和 model 建出來的相同、完整性與外鍵的檢查真的讀結果；`IT/test_ruling_append_only.py`。`record_history` 的檢查先不動，所以沒有快照的仲裁定案仍被拒絕。依實作校正資料表字典與 ER，標記已落地與 Alembic revision。驗證：以上、`BT/integration/test_migrations.py`、`test_review_unit_migration.py`、`test_review_dispute_count_migration.py` 與歷程的遷移測試兩輪；`pnpm check:er`；`pnpm check:specs`；「後端檢查」（D2、D7；等 1.6） [@dba]

## 3. 後端：規則

- [x] 3.1 **先改已上線的「誰能裁」**，不加仲裁：`TK/repository/arbitration_rules.py`；`TK/review_branch.py`、`TK/repository/review_viewers.py`、`TK/repository/reviewer_share.py` 的第三與第四種、`TK/service/review_viewer.py` 改讀它；分支多 `ruled` 與 `annotated`。先把既有測試改成新的規則並看它紅：`BT/unit/task/test_review_branch.py`、`IT/test_review_viewer.py`、`test_review_workspace_unit.py`、`BT/integration/review_board.py`、`BT/support/review_world.py`；新增 `IT/test_arbitration_rules.py`：「每一處說的資格都相同」裡左欄、清單、開啟的三處，全部組合。驗證：以上、`IT/test_reviewer_share.py`、`test_review_list*.py`、`test_review_actionable.py`、`test_review_quick_entry.py` 兩輪，改到的斷言逐條寫在提交說明；「後端檢查」（D1；等 2.1） [@backend-developer]
- [x] 3.2 可處理的第二順位：`TK/repository/reviewer_share.py`，兩個順位各問一次。先寫失敗的：`IT/test_review_actionable.py` 照 delta 改「剩餘量與前進目標一致」的九種，加 `[04-01-S159]`；`IT/test_review_quick_entry.py` 的「仲裁做好前不算」改成「爭議中的單位接在待審之後」；待審與爭議中都有而爭議的排在前面時，仍先開待審。驗證：以上兩輪；「後端檢查」（sd §誰能裁、什麼算可處理；等 3.1） [@backend-developer]
- [x] 3.3 爭議項：`TK/dispute_items.py`。先寫失敗的 `BT/unit/task/test_dispute_items.py`：`[04-02-S245]`、`[04-02-S247]`、`[04-02-S248]`、`[04-02-S299]`、`[04-02-S303]`、`[04-02-S369]`、順序、個數等於 `review_outcome` 的個數（跑 `review_outcome_cases.json` 全部）、一萬組隨機答案裡不同的項沒有相同的鍵、每一筆關係用到哪一端（兩側、沒有爭議的、整個類型一項裡的好幾筆、無法裁決之前改過的、沒有位置的）。`BT/lint/test_answering_no_type_names.py` 的 `BACKEND` 加這個檔案。驗證：該檔；「後端檢查」（等 3.2） [@backend-developer]
- [x] 3.4 最後的答案：`TK/final_answer.py`；`TK/answer_check.py` 的 `_overlaps` 抽成會說出兩邊的共用函式，標記員送出的結果不變。先寫失敗的 `BT/unit/task/test_final_answer.py`：跑完整份案例檔（平台那一半）、「每一種形狀都組得出來」「指得出是哪幾項」、`[04-02-S304]`、「關係跟著實體不列入」「無法裁決之前加的實體也算用到」「整個類型一項裡只有一筆關係不列入」「關係全部不見也定稿」「換了類型的實體算還在」「有兩者皆非時只查選了的」、虛構的輸出類型。只做採 A、採 B 與兩者皆非。`test_answering_no_type_names.py` 加這個檔案。驗證：該檔與 `BT/unit/task/test_answer_check*.py`（不改）；「後端檢查」（D5；sd §最後的答案；等 3.3） [@backend-developer]

## 4. 後端：送出與讀取

- [x] 4.1 送出：`TK/repository/rulings.py`、`TK/service/unit_rulings.py`、`ruling_writer.py`、`arbitration.py`；`TK/service/history_writer.py` 改成檢查一組事件的快照（D7）。先寫失敗的 `IT/test_arbitration.py`：`[04-02-S251]`、`[04-02-S359]`、`[04-02-S360]`、「項目對不上時不寫入」「裁定途中失敗時什麼都不留」「定稿時恰存一份」「採用與兩者皆非混在一起」「一次裁定很多項只存一份」、`[04-02-S484]`、擋下的兩種原因（平台那一半）；`BT/unit/task/test_history_write_checks.py` 與 `IT/test_history_writer.py` 照 delta 改；`IT/test_arbitration_access.py` 加「每一種人裁一次」「自己還沒送出標記的仲裁者什麼都沒有」、`[06-02-S39]`。資格以 3.1 的條件問，不另寫。驗證：以上兩輪；`BT/lint/test_closing_actions.py`、`test_history_access.py`；「後端檢查」（D2、D3；等 3.4） [@backend-developer]
- [x] 4.2 重送、改判被擋與任務時間：`arbitration.py` 的 `replay`，在問執行還在不在進行之前分出重送、已經有人裁定與審核改過；`TK/service/review_submission.py` 的 `replay` 與 `_check_open` 與 `TK/repository/review_revisions.py` 的 `record` 加「還沒有票」。先寫失敗的 `IT/test_arbitration_replay.py`：「裁定重送不多寫」（`assert_last_action_replays`，試標與正式標記）；`IT/test_review_change.py` 加「有票之後改判被拒絕」；`IT/test_closing_action_task_time.py` 加仲裁一則。驗證：以上兩輪；「後端檢查」（D4；等 4.1） [@backend-developer]
- [x] 4.3 讀單位：`TK/service/review_unit_reader.py` 給 `arbitration` 與 `ruling`。先寫失敗的 `IT/test_arbitration_read.py`：`[04-02-S246]`、`[04-02-S253]`（兩種狀態；讀的人看不到沒被採用的值與理由）、`[04-02-S255]`、案例檔的每一例經真的端點讀到的 `arbitration` 逐欄相同、S481 三種人拿到的欄位（`ruling` 裡的 `relationUses` 一律是空的）；`IT/test_review_workspace_unit.py` 的「每一種畫面拿得到的」照 delta 改；`IT/test_review_list_actions.py`：`[04-01-S239]`；`IT/test_review_list.py`：`[04-01-S233]`、「裁定過的單位一直留在清單」；`IT/test_review_list_activity.py`：`[04-01-S232]`。驗證：以上、`IT/test_review_workspace_units.py` 兩輪；「後端檢查」（ac；等 4.2） [@backend-developer]
- [x] 4.4 定稿卡：`TK/service/sent_review.py`、`TK/conflict_chain.py` 給結果、依據、不列入的關係、路線與仲裁的步驟。先寫失敗的 `BT/unit/task/test_conflict_chain.py`（仲裁兩邊、審核員刪掉與加入的項、裁定的人看得到兩邊）；`IT/test_review_final_card.py`：四個欄位、`direct` 與 `revised` 的結果和現在相同、沒有理由、別的審核員看不到沒被採用的值。驗證：以上兩輪；「後端檢查」（D6；等 4.3） [@backend-developer]
- [x] 4.5 數字與回合：`TK/service/review_progress.py` 的 `RecordedReviews.counts`（兩者皆非的票數；現在固定是 0）、`TK/service/workload.py`（待仲裁與待處置），查詢都在 `TK/repository/rulings.py` 與 `review_units.py`。先寫失敗的 `IT/test_arbitration_numbers.py`：`[03-03-S188]`、`[03-03-S199]`、`[03-03-S205]`、`[04-02-S254]`、`[03-03-S253]`（#1258 已合併時連標記進度的端點；沒有合併時照 1.1 的決定移過去）、被排除的不算、退回草稿後的舊一輪不算；`IT/test_arbitration_round_end.py`：「最後一個爭議讓回合結束」（`assert_two_last_actions_complete_once`，真的端點）、`assert_review_counts_hold`、裁定成兩者皆非時不結束。編號從原來的檔案移過來。驗證：以上、`IT/test_review_workload.py`、`test_review_progress.py`、`test_round_completion.py` 兩輪；契約零差異；「後端檢查」（sd §數字；等 4.4） [@backend-developer]

## 5. 後端：證明、量測與文件

- [x] 5.1 同時發生：`IT/test_arbitration_race.py`：「裁定和別的動作真的同時發生」四組、「最後一個單位也說得出原因」三組（回合真的結束，兩種資料庫）、「拒絕不必等別人裁定」。兩條真的連線、兩種先後、每一則有時限、不用睡。驗證：兩輪各連跑 10 次；四種改法都試過會紅、不提交、寫在 PR：檢查移到鎖之後、分出原因移到問執行之後、鎖住之後不再問審核的次數、`lock_for_review` 換成 `lock_unit`；「後端檢查」（D3；等 4.5） [@backend-developer]
- [x] 5.2 歷程的可見範圍：`TK/service/review_facts.py` 的 `RecordedStandings` 接上 `arbitrates` 與 `arbitrated`。在現有的 `IT/test_history_reader_arbiter.py`（準備的資格）旁先寫失敗的 `IT/test_history_reader_arbitration.py`（真的裁定）：「真的資料重跑誰看得到什麼」；`BT/unit/task/test_history_visibility*.py` 斷言不改、重跑。驗證：以上與 `IT/test_history_reader*.py` 兩輪；「後端檢查」（等 5.1） [@backend-developer]
- [x] 5.3 別人看不出來：先寫失敗的 `IT/test_arbitration_isolation.py`：「標記員在試標看不出裁定」（含任務卡的順序）、「記號找不到」、常駐的反例，兩種語言，本文、標頭與紀錄檔。`BT/support/leak_scan.py` 的 `MAY_SELECT` 只替讀單位與送出仲裁放行票與最後的答案，先在 `BT/unit/test_leak_scan_rules.py` 寫失敗的反例；`BT/support/leak_scene.py` 多一個真的裁定過。`IT/test_review_access_matrix.py` 每一格重跑。驗證：以上與 `BT/integration/test_dataset_leak_scan.py`、`IT/test_review_isolation.py`、`test_review_submission_isolation.py`、`test_annotation_answer_lock_isolation.py` 兩輪；「後端檢查」（等 5.2） [@backend-developer]
- [x] 5.4 靜態檢查、虛構的輸出類型與準備資料：`BT/lint/test_review_readers.py` 加「讀票與最後的答案只有列出的地方」的五種樣本；先寫失敗的 `IT/test_arbitration_new_output_type.py`：「虛構的輸出類型不必改程式」。`IT/test_review_list*.py`、`BT/support/review_world.py` 裡註明留給 #1350 的準備資料換成真的裁定，斷言不改。`critical-coverage.json` 加 `arbitration.py`、`unit_rulings.py`、`rulings.py`、`final_answer.py`、`dispute_items.py`。驗證：以上、`BT/lint/test_answer_isolation_paths.py`；`git grep -n '#1350' backend` 只剩本單自己的；「後端檢查」（等 5.3） [@backend-developer]
- [x] 5.5 **量**。先寫失敗的 `IT/test_arbitration_volume.py`：「無關的單位變多時不多查」，以 `BT/support/query_plans.py` 看剛建好沒有統計的、票與排除只有幾十列的、別的任務有很多的、留用的計畫四種。`BT/support/volume_cases.py`、`annotation_volume.py` 與 `scripts/measure-annotation-reads.mjs` 加「仲裁」：sd §花多少 甲的各列與 20,000 個爭議中、2,000 項兩者皆非、500 個爭議項；先在 `scripts/tests/measure-annotation-reads.test.mjs` 寫失敗的判斷。**在 GitHub 的主機上**兩種資料庫各三次、取最高。驗證：該檔兩輪；`node --test scripts/tests/measure-annotation-reads.test.mjs`；「二十萬筆的仲裁都在上限內」結束碼 0，數字與拿著任務的鎖多久寫進 PR 與 sd §花多少。**任何一次超過上限就停下回報**，不自己加索引；沒有統計的大型試標照 #1479 Q7 只印出來（等 5.4） [@backend-developer]
- [x] 5.6 依實作校正 `docs/diagrams/architecture/` 的 `backend-modules.mdx`、`error-codes.mdx`、`endpoint-authorization.mdx`，拿掉本單的「規劃」；`CHANGELOG.md` 加仲裁一條，「不要發版」改成等 #1517 與 #1259，升版事項寫先停後端、有票之後不能降版，與退回前一版程式時會看到什麼（design §Migration Plan）。重新產生 `openapi.json` 與前端型別並確認與 `api-contract.md` 一致。驗證：`pnpm check:specs`；契約零差異；`BT/integration/test_exported_document.py`；「後端檢查」（等 5.5） [@backend-developer]

## 6. 關卡：後端審查

- [x] 6.1 併入最新的 `origin/main`，跑「後端檢查」、契約零差異、`pnpm test:scripts`、`pnpm check:specs`、`pnpm check:er`，推上草稿 PR，CI 全部 `success`，`coverage` job 的 `answer-isolation` 不低於 90%。再由主 session 以 `codex exec` 審查，特別看：有沒有一條路讓當事人、還沒送出的、看著舊審核的人裁得進去；五處說的資格是不是同一份；拒絕有沒有先等鎖；上鎖的順序；一個單位會不會有兩份裁定；最後的答案和票對不對得上；放寬快照之後還有誰漏帶；標記員看不看得出來。Critical 與 High 修好、重審。驗證：PR 上有審查留言，沒有未解決的 Critical 或 High；**通過之前前端不開始**（Codex 後端三輪沒有未解決的 Critical 或 High；CI 在 ee7b80f48 全部通過） [@backend-developer]

## 7. 前端

- [x] 7.1 **共用層**：`frontend/src/lib/final-answer.ts`；`RL/ruling-item.tsx`、`ruling-reason.tsx`、`reason-audience-note.tsx`、`leaving-relations.tsx`、`ruled-rows.tsx`；語言檔。只收資料與文字，不匯入 `features/`。先寫失敗的 `frontend/src/lib/final-answer.test.ts`（讀 `backend/tests/contracts/final_answer_cases.json` 跑全部，輸入只用案例裡的 `arbitration`、`answer` 與選擇，少一種形狀就失敗；「兩邊跑同一份最後答案的案例」「預覽用真的回應算也相同」；型別用產生的 API 型別）、`RL/ruling-item.test.tsx`（一組有名稱、按下的狀態、合不起來的說明相連）、`RL/leaving-relations.test.tsx`（一種、多種、連帶「無法判定」、沒有時不出現，兩種語言）。元件展示頁加這幾個。`critical-coverage.json` 的前端清單加 `final-answer.ts`。驗證：以上、`src/lib/i18n`、元件展示頁的測試；暫時改掉一邊的規則會紅，不提交；「前端檢查」（D5、D8；等 6.1） [@frontend-developer]
- [x] 7.2 仲裁版面：`RA/arbitration-card.tsx`，由 `RV/review-unit.tsx` 接上。先寫失敗的 `RA/arbitration-card.test.tsx`：`[04-02-S236]`、`[04-02-S249]`、`[04-02-S250]`（四種、兩種語言）、`[04-02-S428]`（兩種、兩種語言）、`[04-02-S480]`（兩種語言）、選了就看得到會不列入的關係。驗證：以上、`RV/review-unit.test.tsx`、「標記員與審核卡沒有變」；「前端檢查」（ui §仲裁版面；等 7.1） [@frontend-developer]
- [x] 7.3 送出與去向：`RA/send-arbitration.ts`、`RA/use-arbitration-submit.ts`；`AW/submission/action-row.tsx` 沿用；`APP/annotation-workspace-shortcuts.ts` 審核員多一列「送出仲裁」，只在有用時列出。先寫失敗的 `RA/send-arbitration.test.ts`（ac 的錯誤表甲的各列、衝突而沒有變時自動再送一次、內容沒有出現在主控台）與 `APP/annotation-workspace-page.arbitration.test.tsx`：`[04-02-S252]`、`[04-02-S472]`（四種、兩種語言）、`[04-02-S474]`、`[04-02-S475]`（各兩種、兩種語言）、`[04-02-S482]`、「裁定讓單位定稿就停下」「裁定沒有收到回應」「仲裁版面的送出鍵」、連按只送一次、結果回來時已經換到別的單位。`APP/annotation-list-page.review*.test.tsx`：`[04-01-S240]`（兩種語言）。驗證：以上、`src/features/app-shell`、「標記員與審核卡沒有變」；「前端檢查」（ui §寫入的結果；等 7.2） [@frontend-developer]
- [x] 7.4 沒送出的裁定：`RA/unsaved-rulings.ts`；`RV/unsaved-reviews.ts` 的關閉視窗多收它，名稱與順序的規則同一份。先寫失敗的 `RA/unsaved-rulings.test.ts`（換任務、登出、換帳號、審核改過、有人裁定）與 `APP/annotation-workspace-page.review-unsaved.test.tsx` 加 `[04-02-S476]`、`[04-02-S477]`（兩種語言）、「看過新的審核之後從頭選」、網址與瀏覽器的儲存空間沒有內容。驗證：以上，既有的斷言不改；「前端檢查」（等 7.3） [@frontend-developer]
- [x] 7.5 裁定之後：`RA/ruled-card.tsx`；`RV/submitted-review-card.tsx`、`RV/unit-context.tsx` 與不能送出的說明。先寫失敗的 `RA/ruled-card.test.tsx`：`[04-02-S481]`（三種人、兩種語言，含橫幅）、「裁定過等處置時換一句」、`[04-02-S483]`（還沒裁定與裁定之後，兩種語言）、沒有資格的審核員看到的逐項（N1，`item` 是 `null` 時只寫輸出類型）；`RV/submitted-review-card.test.tsx`：`[04-02-S365]`；`RV/review-unit.test.tsx`：`[04-01-S241]`（工作區那一半，兩種語言；清單那一半由 3.1 的補充測試守）。驗證：以上、「標記員與審核卡沒有變」；「前端檢查」（ui §裁定之後；等 7.4） [@frontend-developer]
- [x] 7.6 定稿卡：`RV/final-card.tsx`、`conflict-chain.tsx`、`review-route.ts`。先寫失敗的 `RV/final-card.test.tsx` 加 `[04-02-S338]`（兩種語言）、「不列入的關係各一列」「沒有標的那一側在定稿卡寫同一個字」「責任鏈接上仲裁」，既有的斷言不改；`RV/review-flow-sheet.test.tsx` 加仲裁那一條路。驗證：以上；「前端檢查」（ui §定稿卡；等 7.5） [@frontend-developer]
- [x] 7.7 兩句既有的說明：`admin.json` 的「裁定爭議」、`taskDetail.json` 的仲裁者清單，中英文。先寫失敗的 `frontend/src/features/admin/role-settings/role-settings-read.test.tsx`：`[06-02-S86]`；設定分頁審核設定的測試：`[03-03-S144]`（從原來的測試移過來）。依實作校正 `docs/diagrams/architecture/frontend-routes.mdx`，拿掉本單的「規劃」。驗證：以上；`git grep -n 'arbiter_ids' frontend/src/lib` 沒有；`pnpm check:specs`；「前端檢查」（等 7.6） [@frontend-developer]

## 8. 關卡：前端審查

- [x] 8.1 併入最新的 `origin/main`，「前端檢查」、契約零差異、`pnpm check:specs`；CI 全部 `success`。主 session 以 `codex exec` 審查群組 7，特別看：`final-answer.ts` 和平台會不會不同；`components/ruling/` 有沒有讀到工作區的東西；別人先裁定與審核改過時留下什麼、丟掉什麼；結果回來時換了單位；網址、儲存空間與主控台有沒有鍵或答案；標記員與送出審核有沒有變。驗證：PR 上有審查留言，沒有未解決的 Critical 或 High；**通過之前不開始群組 9**（Codex 前端三輪沒有未解決的 Critical 或 High；CI 在 ee7b80f48 全部通過） [@frontend-developer]

## 9. E2E 與原型對照

- [x] 9.1 `e2e/shared/annotation-arbitration.ts`：「勾一位仲裁者」「裁定一個單位」，都走真的端點或畫面。新增 `e2e/annotation/annotation-arbitration.spec.ts`：兩個瀏覽器的兩位仲裁者（「別人先裁定就換成現在的樣子」）、審核員改判之後再裁定、送出後清單與左欄跟著變、「三種寬度都裁得完」「只用鍵盤仲裁」、標記員在另一個瀏覽器只看到規格准的。`e2e/annotation/annotation-review-list.spec.ts` 與 `annotation-review-list-layout.spec.ts` 裡 S126 到 S129、S176 用到的爭議與裁定改成真的，斷言不改。驗證：以自己的埠、`--repeat-each=3`；`pnpm --filter e2e test:static`（等 8.1） [@frontend-developer]
- [x] 9.2 `finishRound` 換成真的：`e2e/shared/trial-rounds.ts` 改成 `endRound`（真的送出標記與審核）與 `setRoundIaa`（只寫 IAA 的結果；D9），`e2e/shared/task_db.py` 的 `finish-round` 換成只寫 IAA 的指令，拿掉改任務狀態的部分與檔頭過時的說明；用到的 17 個測試檔與 `e2e/shared/annotation-guidelines.ts` 改呼叫，斷言不改；`e2e/annotation/annotation-answer-lock.spec.ts` 的 `[04-02-S402]` 因此是真的審完而結束的回合。驗證：這些檔案逐一通過；`git grep -nE 'finishRound|finish-round' e2e` 沒有；前後的時間寫進 PR，一段超過 CI 的時限就停下回報（等 9.1） [@frontend-developer]
- [x] 9.3 從試標走到正式標記（#1419 移交）：新增 `e2e/task-management/trial-to-official.spec.ts`，全程只用畫面與真的端點：發布試標、兩位標記員送出、審核一筆通過一筆修正、仲裁定稿、任務自己變成等待 IAA 確認並看到真的數值、開始正式標記、送出、審核、仲裁、標記完成。驗證：`--repeat-each=3`；檔案裡沒有用到 `task_db.py` 的狀態指令（等 9.2） [@frontend-developer]
- [x] 9.4 校正 1.7 的 `style-map.json` 的前端 selector、網址與步驟；啟動自己的前後端跑 `node scripts/compare-prototype-impl.mjs openspec/changes/annotation-arbitration/style-map.json --frontend <網址>`，除了例外表沒有其他差異；量不到的照 ui §版面與控制項對照 逐條看，375、768、1024、1470，淺色與深色、中文與英文。沒有依據的差異停下回報。驗證：結束碼 0，回報輸出（等 9.3） [@frontend-developer]

## 10. 最後核對

- [ ] 10.1 併入最新的 `origin/main`，照 D §和其他單的重疊 逐列對齊；MODIFIED 的條文和主規格逐條比。本機執行並回報摘要：「後端檢查」、契約零差異、「前端檢查」、`pnpm --filter e2e test:static`、`pnpm test:scripts`、`pnpm check:specs`、`pnpm check:er`、`pnpm check:scenarios --page 04-01,04-02,03-03,06-02`、`pnpm exec openspec validate annotation-arbitration --strict`；`git diff --name-only origin/main...HEAD` 沒有 `docs/specs/`（模組索引的實作進度除外：`04-annotation`、`03-task-management`、`06-admin`）、`design/prototype/`、`design/system/tokens/`。群組 9 的改動交主 session 以 `codex exec` 看過（留著：歸檔後的提交由 PR #1528 的 CI 確認，未全部通過不合併） [@backend-developer]
- [ ] 10.2 以 PR 的 CI 證明本機沒有跑的全部測試並回報每個 job 的連結：`backend-sqlite`、`backend-postgres`（0 skipped）、`backend-redis`、`coverage`、`frontend`、E2E 的各段、`api-contract`、`compose`、`scenario-coverage`。驗證：全部 `success`；有偶發失敗要查出原因，不靠重跑過關（留著：歸檔後的提交由 PR #1528 的 CI 確認，未全部通過不合併） [@backend-developer]

## 44 條的主責測試

沒有寫規格編號的是 04-02；△ 是只驗一部分的，另一半見後面。

| 在哪裡驗 | task | 檔案                                                        | 編號                                                 | 條數 |
| :------- | :--- | :---------------------------------------------------------- | :--------------------------------------------------- | ---: |
| 後端     | 3.2  | `IT/test_review_actionable.py`                              | 04-01-S159                                           |    1 |
| 後端     | 3.3  | `BT/unit/task/test_dispute_items.py`                        | S245、S247、S248、S299、S303、S369                   |    6 |
| 後端     | 3.4  | `BT/unit/task/test_final_answer.py`                         | S304                                                 |    1 |
| 後端     | 4.1  | `IT/test_arbitration.py`                                    | S251△、S359△、S360△、S484△                           |    4 |
| 後端     | 4.1  | `IT/test_arbitration_access.py`                             | 06-02-S39                                            |    1 |
| 後端     | 4.3  | `IT/test_arbitration_read.py`                               | S246、S253、S255△                                    |    3 |
| 後端     | 4.3  | `IT/test_review_list*.py`                                   | 04-01-S232、04-01-S233、04-01-S239                   |    3 |
| 後端     | 4.5  | `IT/test_arbitration_numbers.py`                            | S254、03-03-S188△、S199△、S205△（S253△ 由 #1258 接） |    4 |
| 前端     | 7.2  | `RA/arbitration-card.test.tsx`                              | S236、S249、S250、S428、S480△                        |    5 |
| 前端     | 7.3  | `APP/annotation-workspace-page.arbitration.test.tsx`        | S252、S472△、S474、S475、S482                        |    5 |
| 前端     | 7.3  | `APP/annotation-list-page.review*.test.tsx`                 | 04-01-S240                                           |    1 |
| 前端     | 7.4  | `APP/annotation-workspace-page.review-unsaved.test.tsx`     | S476△、S477△                                         |    2 |
| 前端     | 7.5  | `RA/ruled-card.test.tsx`                                    | S481、S483△                                          |    2 |
| 前端     | 7.5  | `RV/submitted-review-card.test.tsx`、`review-unit.test.tsx` | S365、04-01-S241                                     |    2 |
| 前端     | 7.6  | `RV/final-card.test.tsx`                                    | S338                                                 |    1 |
| 前端     | 7.7  | 角色設定、審核設定的測試                                    | 06-02-S86、03-03-S144                                |    2 |
| E2E      | 9.2  | `e2e/annotation/annotation-answer-lock.spec.ts`             | S402                                                 |    1 |
| 合計     |      |                                                             |                                                      |   44 |

另一半：S251 (2)、S476 (2)、S477 (2)、S480 (2)、S483 (3)(4)、03-03-S188、S199、S205、S253 裡處置之後的例外數字 → #1517；S255、S359、S360、S484 在操作紀錄頁籤上看到的 → #1351；S472 (3)(4) 操作紀錄的那一列 → #1351。

重跑不計數：03-03-S197（9.3）、04-01-S126 到 S129、S174、S176（9.1）。
