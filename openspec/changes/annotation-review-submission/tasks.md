# Tasks

依據：行為看 `specs/`，選擇看 [design.md](./design.md)（下稱 D），做法看 [system-design.md](./system-design.md)（下稱 sd），欄位看 [api-contract.md](./api-contract.md)（下稱 ac），畫面看 [ui-design.md](./ui-design.md)（下稱 ui），預設做法看 [clarification.md](./clarification.md)（An）。

## 怎麼分工

| 線   | 群組   | 只改這些                                                                                                     | 什麼時候開始                |
| :--- | :----- | :----------------------------------------------------------------------------------------------------------- | :-------------------------- |
| 後端 | 1      | 契約：`backend/`、`openapi.json`、`frontend/src/api/generated/`、`frontend/nginx.conf`，與前端測試資料補欄位 | **#1228 與 #1319 合併之後** |
| 後端 | 2 到 5 | `backend/`、`docs/diagrams/`（`frontend-routes.mdx` 除外）、`scripts/`、`critical-coverage.json` 的後端清單  | 群組 1 之後，依序           |
|      | 6      | 關卡，不改功能                                                                                               | 群組 5 之後                 |
| 前端 | 7      | `frontend/src/`（`api/generated/` 除外）、`frontend-routes.mdx`、`critical-coverage.json` 的前端清單         | 關卡 6.1 通過之後，依序     |
|      | 8      | 關卡，不改功能                                                                                               | 群組 7 之後                 |
| 前端 | 9      | `e2e/`、本 change 的 `style-map.json` 與 `ui-design.md` 的數值；9.5 由後端做，只改 `backend/tests/`          | 關卡 8.1 通過之後           |
|      | 10     | 不改功能，只檢查                                                                                             | 全部完成後                  |

一個 worktree，**同時只有一位**，照編號做。以路徑 `git add`，不用 `git stash`。每個 task 的檢查通過就提交一次。前端發現契約要改時停下來，由後端改完、提交，前端再接。

共同約定：

- **路徑**：`TK/` 是 `backend/app/modules/task/`，`BT/` 是 `backend/tests/`，`IT/` 是 `backend/tests/integration/task/`，`AW/` 是 `frontend/src/features/annotation/annotation-workspace/`，`RV/` 是 `AW/review/`，`APP/` 是 `frontend/src/app/`。語言檔在 `frontend/src/lib/i18n/locales/{zh-TW,en}/`，字面照 ui §字面
- **TDD**：先寫失敗的測試，確認紅燈是因為行為還沒做，再實作。同一個 task 交付測試與實作；每次提交之後分支上沒有紅的測試
- **編號**：寫在測試標題的開頭（`[04-02-S<n>]`），一個編號只由一個 task 的一則測試主責，見最後的對照表。前面的單標過、這次才驗完剩下一半的，把標記移過來，原來的測試留著、只拿掉編號。補充的測試只寫 Scenario 名稱
- **兩輪**：`cd backend && uv run pytest -n 2 <檔案>` 與 `cd backend && TEST_DATABASE_URL=postgresql+asyncpg://... uv run pytest -n 2 <檔案>`（本機 `docker run postgres:16`，用自己的埠），PostgreSQL 那一輪 0 skipped
- **後端檢查**：`cd backend && uv run ruff check . && uv run ruff format --check . && uv run mypy --strict app tests/support && uv run lint-imports && uv run pytest -m lint -p no:xdist tests/lint && uv run pytest tests/unit/test_size_limits.py`
- **前端檢查**：`pnpm --filter frontend lint && pnpm --filter frontend typecheck && pnpm --filter frontend build`
- **跑指定的前端測試**：`cd frontend && pnpm exec vitest run --maxWorkers=2 <檔案>`
- **標記員沒有變**：改到共用檔案的前端 task 另跑 `src/features/annotation` 與 `src/app/annotation-workspace-page*.test.tsx`，標記員的斷言一條都不改
- **E2E 用自己的埠，一次一個檔案**：`E2E_BASE_URL=http://localhost:5329 E2E_API_URL=http://localhost:8329 pnpm --filter e2e exec playwright test --trace=off <檔案>`，先確認沒有人用。寄信的替身固定在 4319，別的 worktree 正在跑 E2E 時等它結束
- **契約零差異**：`pnpm api:sync` 之後 `git status --porcelain -- backend/openapi.json docs/diagrams/architecture/api.openapi.json frontend/src/api/generated` 沒有輸出
- **完整的測試只在 CI 跑**。本機只跑 task 列出的檔案
- 讀內容的檔案寫好的那個 task 就加進 `critical-coverage.json` 的 `answer-isolation`
- 假資料的記號用 `CANARY-` 開頭

## 1. 契約先定

- [x] 1.1 併入最新的 `origin/main`，確認 #1228、#1319 都在裡面，再核對下列各項，把「相同／不同」寫進 issue #1229；**不同就停下回報，不自己轉接**：(1) 規格的 46 列與重跑的 6 列；(2) `specs/` 的 MODIFIED 與 REMOVED 和 `openspec/specs/` 逐條比，只差本單改的字；(3) `lock_for_review`、`review_revision`、`reviewed_answer`、`ReviewViewerReader.locate`、`compare`、`ReviewerShareRepository` 還在，sd §分層與類別「沿用、不改」的也是；(4) #1319 §每一個寫入的人怎麼上鎖 的表和現在的程式相同；(5) `cd backend && uv run alembic heads` 只有一個；(6) #1406 已合併，`e2e/task-management/single-annotator.spec.ts` 在 `main`。驗證：`pnpm exec openspec validate annotation-review-submission --strict` 沒有「Archive would refuse」的訊息 [@backend-developer]
- [x] 1.2 端點與欄位：`TK/schemas/review_submission.py`、`TK/router/review_workspace.py` 的 `update_review_submission`（授權之後才讀 body，上限同標記員的送出）、`TK/schemas/review_workspace.py` 的四個欄位（先一律 `null`）、`TK/errors.py` 的三個碼與兩種語言的訊息。service 先只丟 `NotFoundError`。`frontend/nginx.conf` 的 6m 路徑加上 `review-submission`。先寫失敗的 `BT/unit/task/test_review_schemas.py`（欄位名單、可不可以是空值、標記員的回應沒有多欄位）、`BT/unit/task/test_annotation_errors.py`、`IT/test_review_submission_access.py`（`401`、`403`、`404`、`413`、`422` 的形狀）；把 `updateReviewSubmission` 登記進 `BT/support/leak_calls.py`。`pnpm api:sync` 之後，前端型別檢查指出缺欄位的測試資料只補 `null`。驗證：以上兩輪；`BT/integration/test_dataset_leak_scan.py` 兩輪；`cd backend && uv run pytest tests/unit/test_openapi.py tests/unit/test_openapi_components.py tests/unit/test_openapi_tags.py`；`pnpm --filter frontend typecheck`；契約零差異；「後端檢查」（ac；等 1.1） [@backend-developer]
- [x] 1.3 兩邊共用的案例檔 `BT/contracts/review_outcome_cases.json`：一例給任務的輸出類型與形狀、標記員的作答、送來的決策與答案，期望擋下的原因、定稿或爭議、個數。含每一種作答形狀、三種決策、空的、改了又改回、實體與關係合併、無法裁決而清空、勾「無法判定」沒有理由。先寫失敗的 `BT/unit/task/test_review_outcome_cases.py`：每一份作答都過得了 `check_answer_payload`、少一種形狀就失敗。重新產生 `openapi.json` 與前端型別並確認與 `api-contract.md` 一致。驗證：該檔；契約零差異；「後端檢查」（D2；等 1.2） [@backend-developer]

## 2. 遷移

- [x] 2.1 新增 Alembic revision，接在當時唯一的 head 之後：`annotation_review_submission_revision` 加 `dispute_count`（不可為空、伺服器預設 0、有說明），有任何修訂時拒絕降版；`TK/models/review_revisions.py` 同步。先寫失敗的 `BT/integration/test_review_dispute_count_migration.py`：「升到最新後有個數」「有審核內容時拒絕降版」，並確認觸發器仍擋下修改與刪除。依實作校正資料表字典與 ER，標記已落地與 Alembic revision，拿掉「規劃」。驗證：該檔與 `BT/integration/test_review_unit_migration.py`、`test_migrations.py`、`IT/test_review_revision_append_only.py` 兩輪；`pnpm check:er`；`pnpm check:specs`；「後端檢查」（D7、A10；等 1.3） [@dba]

## 3. 後端：規則與鎖

- [x] 3.1 檢查與結果：`TK/review_outcome.py`，比對用 `TK/answer_diff.py` 的 `compare`，改過的答案用 `TK/answer_check.py` 的 `check_answer`，不另寫。先寫失敗的 `BT/unit/task/test_review_outcome.py`：跑完整份案例檔（「兩邊跑同一份案例」平台那一半）、「每一種擋下的原因」、虛構的輸出類型；`BT/unit/task/test_answer_diff.py` 加 `[04-02-S101]`。`BT/lint/test_answering_no_type_names.py` 的 `BACKEND` 加這個檔案。驗證：以上；「後端檢查」（D2；sd §檢查與結果；等 2.1） [@backend-developer]
- [x] 3.2 收尾動作不移動更新時間：`TK/repository/member_writes.py` 加 `hold_task`，`TK/service/closing_actions.py` 改用它；`lock_task` 與它的其他呼叫者不改。先寫失敗的 `IT/test_closing_action_task_time.py`：「送出審核不換任務卡的位置」「任務列表的更新時間不跟著審核變」「回合結束時才更新」「仍然一個接一個」，都先以 `BT/support/closing.py` 的 `Closer` 走。驗證：該檔、`IT/test_round_completion.py`、`test_task_cycle_closure.py`、用到 `ClosingActionRunner` 的其他檔案兩輪，斷言不改（`updated_at` 的除外，逐條寫在提交說明）；把寫回的值拿掉時會紅，不提交；「後端檢查」（D5、A1；等 3.1） [@backend-developer]
- [x] 3.3 哪些單位可處理：`TK/repository/reviewer_share.py` 的 `remaining`、`next_actionable`，一段條件兩個結果。先寫失敗的 `IT/test_review_actionable.py`：`[04-02-S185]`（六種準備，直接問 repository）、試標與正式標記分開。驗證：該檔與 `IT/test_reviewer_share.py`（不改）兩輪；「後端檢查」（sd §送出之後；等 3.2） [@backend-developer]

## 4. 後端：送出與讀取

- [x] 4.1 送出：`TK/repository/review_revisions.py`、`TK/service/review_submission.py`，照 sd §送出時 的 16 步。先寫失敗的 `IT/test_review_submission.py`：`[04-02-S177]`、`[04-02-S212]`、`[04-02-S216]`、`[04-02-S221]`、「無法裁決不檢查答案」「輸出類型對不上」「每一種歷程」「途中失敗時什麼都不留」「標記員的作答與成員資格不動」「標記員先改過」（還不用兩條連線）；`IT/test_review_submission_access.py` 加「每一種人送一次」、`[06-02-S45]`、「開著時才輪到自己標就不能送出」的平台那一半。回應的 `actionable` 用 3.3 的兩個查詢。驗證：以上兩輪；`BT/lint/test_closing_actions.py`、`test_history_access.py`；「後端檢查」（D1、D3、D4；等 3.3） [@backend-developer]
- [x] 4.2 重送與改判：`replay` 與只讀那一段的重送。先寫失敗的 `IT/test_review_submission_replay.py`：「讓回合結束的那一次重送」（`assert_last_action_replays`，試標與正式標記）；`IT/test_review_change.py`：「改判仍是爭議」「改判之後定稿」、離冊與重新加入的人、不在修改狀態的舊請求、同一份內容不多一份歷程。驗證：以上兩輪；「後端檢查」（sd §重送、§改自己的審核；等 4.1） [@backend-developer]
- [x] 4.3 送出之後的下一個與通知的接點：`TK/service/review_events.py` 的 `after_all_reviewed`，由 `TK/service/review_submission.py` 在提交之後呼叫。先在 `IT/test_review_actionable.py` 寫失敗的：「前進可以往前」（經真的端點；編號 `[04-02-S180]` 由 7.3 主責）、「還有待審時不說」、算下一個失敗時回 `500` 而審核已成立、重送算得出來。驗證：該檔兩輪；「後端檢查」（sd §送出之後；等 4.2） [@backend-developer]
- [x] 4.4 讀回：`TK/conflict_chain.py`、`TK/service/sent_review.py`、`TK/service/history_reader.py` 的 `settled_chain`、`TK/history_visibility.py` 的 `settled`，由 `TK/service/review_unit_reader.py` 接上；`own_dispute` 也給實體。先寫失敗的 `BT/unit/task/test_conflict_chain.py`（每一種形狀、無法裁決、加過又收回、多次改判）、`BT/unit/task/test_history_visibility.py`（全部組合多一種用途）、`IT/test_history_reader_reviewer.py`：「只有已定稿的單位有」「別的用途不變」；`IT/test_review_final_card.py`：「別的審核員看不到改過的值」、兩條路線、沒有理由；`IT/test_review_workspace_unit.py` 的「每一種畫面拿得到的」照 delta 改。驗證：以上兩輪；「後端檢查」（D6；等 4.3） [@backend-developer]
  - 註：4.4 的內容和 4.5 在同一個提交 `f93785e96`；4.4 的提交因為標題太長被擋下，沒有改寫歷史
- [x] 4.5 回合與結案：先寫失敗的 `IT/test_review_round_end.py`：`[03-03-S197]`（`assert_two_last_actions_complete_once`，真的端點）、`[03-03-S202]`、`[03-03-S329]`、`assert_review_counts_hold` 含爭議中的。`[03-03-…]` 三個編號從原來的檔案移過來。驗證：該檔、`IT/test_round_completion.py`、`test_review_progress.py` 兩輪；契約零差異；「後端檢查」（等 4.4） [@backend-developer]

## 5. 後端：證明、量測與文件

- [x] 5.1 同時發生：把 `BT/support/review_units.py` 的 `send_review` 換成呼叫真的送出審核。先寫 `IT/test_review_submission_race.py`：標記員兩種先後、兩個視窗、存同一個單位的草稿兩種、別的單位不必等、「拒絕不必等別人的寫入」；`IT/test_review_submission_race_members.py`：背景的分派、別人第一次送出、停用與移除審核員、停用與移除標記員、加入審核員。兩條真的連線、兩種先後、每一則有時限、不用睡；標 S 的 SQLite 也做。驗證：兩輪各連跑 10 次；四種改法都試過會紅、不提交、寫在 PR：檢查移到鎖之後、答案在鎖名額之前讀、`lock_for_review` 換成 `lock_unit`、拿到單位之後呼叫 `ReviewAssignment`；「後端檢查」（D3、D4；sd §同時發生；等 4.5） [@backend-developer]
- [x] 5.2 重跑用準備資料驗過的：#1319 的 S148、S150、S152、S153、S155、S156、S329、S402、S411 裡後端的那幾則與 `IT/test_annotation_answer_lock_race.py`；`IT/test_review_assignment_*.py`、`test_review_workload.py`、`test_review_unit_state.py`、`test_review_progress.py` 裡標明 #1229 的。準備資料只留「怎麼送都到不了的狀態」用，拿掉說明裡過時的 #1229。驗證：以上兩輪；`git grep -n '#1229' backend/tests` 只剩本單自己的（等 5.1） [@backend-developer]
- [x] 5.3 換人與數字：先寫失敗的 `IT/test_review_submission_members.py`：`[04-02-S367]`、`[04-02-S425]`、`[06-01-S77]`；`IT/test_review_numbers.py`：`[03-03-S174]`、`[03-03-S326]`。審核都經真的端點送出。驗證：兩輪；「後端檢查」（等 5.2） [@backend-developer]
- [x] 5.4 別人看不出來：先寫失敗的 `IT/test_review_submission_isolation.py`：「標記員在試標看不出結果」（含任務卡的順序）、「別人的端點找不到爭議中的內容」「只差受保護內容時逐字相同」「比對真的抓得到差異」（常駐的反例，不改產品的程式），兩種語言，本文、標頭與紀錄檔。`BT/support/leak_scan.py` 的 `MAY_SELECT` 只替 `updateReviewSubmission`、`getReviewWorkspaceUnit` 放行送出過的 `decision_payload`，先在 `BT/unit/test_leak_scan_rules.py` 寫失敗的反例（左欄、外框、存草稿取它）；`BT/support/leak_scene.py` 多一個真的爭議中與真的已定稿。`IT/test_review_access_matrix.py` 每一格重跑。驗證：以上與 `BT/integration/test_dataset_leak_scan.py`、`IT/test_review_isolation.py`、`test_annotation_answer_lock_isolation.py` 兩輪；「後端檢查」（sd §標記員與別人看得出什麼；等 5.3） [@backend-developer]
- [x] 5.5 靜態檢查與虛構的輸出類型：`BT/lint/test_review_readers.py` 開兩處、加「讀送出過的審核內容只有兩處」的四種樣本；先寫失敗的 `IT/test_review_submission_new_output_type.py`：「虛構的輸出類型走得到定稿」。`critical-coverage.json` 的 `answer-isolation` 加 sd §測試 列的五個檔案。驗證：以上、`BT/lint/test_answer_isolation_paths.py`、`test_annotation_list_readers.py`（標記員那一側不放寬）；「後端檢查」（D8；等 5.4） [@backend-developer]
- [x] 5.6 **量**（A11）。先寫失敗的 `IT/test_review_submission_volume.py`：正式標記送出的查詢次數與走過的列，在 20 筆與 200,000 筆的執行裡相同。`BT/support/volume_cases.py`、`annotation_volume.py` 與 `scripts/measure-annotation-reads.mjs` 加「送出審核」：sd §花多少 的四種；先在 `scripts/tests/measure-annotation-reads.test.mjs` 寫失敗的判斷。主機閒置時才量（平均負載高於核心數的一半就不量），兩種資料庫各三次、取最高。驗證：該檔兩輪；`node --test scripts/tests/measure-annotation-reads.test.mjs`；「二十萬筆都在上限內」結束碼 0，數字與拿著任務的鎖多久寫進 PR 與 sd §花多少。**任何一次超過上限就停下回報**，不自己加索引（等 5.5） [@backend-developer]
- [x] 5.7 依實作校正 `docs/diagrams/architecture/` 的 `backend-modules.mdx`（送出審核那一節、§任務狀態、完成條件與結案 的上鎖、§標記歷程 的用途）、`error-codes.mdx`、`endpoint-authorization.mdx`，拿掉本單的「規劃中」；`CHANGELOG.md` 的升版事項寫「#1350 與 #1259 之前不要發版」。重新產生 `openapi.json` 與前端型別並確認與 `api-contract.md` 一致。驗證：`pnpm check:specs`；契約零差異；`BT/integration/test_exported_document.py`；「後端檢查」（等 5.6） [@backend-developer]

## 6. 關卡：後端審查

- [x] 6.1 併入最新的 `origin/main`，跑「後端檢查」、契約零差異、`pnpm test:scripts`、`pnpm check:specs`、`pnpm check:er`，推上草稿 PR，CI 全部 `success`，`coverage` job 的 `answer-isolation` 不低於 90%。再由主 session 以 `codex exec` 審查，特別看：有沒有一條路讓不歸他的、自己還沒送出的、看著舊答案的人寫得進去；拒絕有沒有先等鎖；上鎖的順序；重送會不會變成兩次；標記員從時間、順序或拒絕看不看得出來；責任鏈給了別人什麼；`hold_task` 影響到誰。Critical 與 High 修好、重審。驗證：PR 上有審查留言，沒有未解決的 Critical 或 High；**通過之前前端不開始**（[CI 37 項全部通過](https://github.com/label-suite/label-suite/actions/runs/52514600977)（`4882b1e17`）；Codex 後端兩輪沒有未解決的 Critical 或 High，見 PR #1510 的留言） [@backend-developer]

## 7. 前端

- [x] 7.1 後果與操作列：`RV/review-check.ts`；`AW/submission/action-row.tsx` 多收可以不給的後果提示與按鈕的字；`annotationWorkspace` 語言檔兩種語言，拿掉 #1228 的 N1、N2。先寫失敗的 `RV/review-check.test.ts`（讀 `backend/tests/contracts/review_outcome_cases.json` 跑全部案例，少一種形狀就失敗）、`RV/submit-consequence.test.tsx`：`[04-02-S190]` 到 `[04-02-S197]`、`[04-02-S199]`；「沒存下來時不說會自動存」（同一個檔案；#1228 在 `APP/annotation-workspace-page.review.test.tsx` 的那一則改掉過渡的句子）；`AW/submission/action-row.test.tsx` 加一則，既有的不改。`critical-coverage.json` 的前端清單加 `review-check.ts`。驗證：以上、`APP/annotation-workspace-page.review.test.tsx`、`src/lib/i18n`、「標記員沒有變」；暫時改掉一邊的規則會紅，不提交；「前端檢查」（D2；等 6.1） [@frontend-developer]
- [x] 7.2 送出：`RV/send-review.ts`、`RV/use-review-submit.ts`；`RV/use-decision-draft.ts` 送出時停掉、沒有成立時恢復；耗時用 `AW/submission/use-lead-time.ts`。先寫失敗的 `RV/send-review.test.ts`（ac 的錯誤表逐列、衝突而單位沒變時自動再送一次、送的是快照的記號、內容沒有出現在主控台）與 `APP/annotation-workspace-page.review-submit.test.tsx`：`[04-02-S174]`、`[04-02-S175]`（三種、兩種語言）、`[04-02-S176]`、`[04-02-S430]`（四種、兩種語言）、`[04-02-S32]`、「沒有收到回應時可以再按」、連按只送一次。驗證：以上、`RV/use-decision-draft.test.ts`、`AW/use-sample-shortcuts.test.tsx`、「標記員沒有變」；「前端檢查」（D9；等 7.1） [@frontend-developer]
- [x] 7.3 去向：成立之後改快取、換單位、回清單。先寫失敗的測試，放 `APP/annotation-workspace-page.review-submit.test.tsx`：`[04-02-S179]`、`[04-02-S180]`、`[04-02-S181]`、`[04-02-S182]`（兩種說明）、`[04-02-S183]`、「結果回來時已經換到別的單位」、焦點與朗讀。`APP/annotation-workspace-shortcuts.ts` 審核員多一列「送出審核」，只在有用時列出；先在它的測試檔寫失敗的一則。驗證：以上、`src/app/annotation-list-page*.test.tsx`、`src/features/app-shell`、「標記員沒有變」；「前端檢查」（ui §寫入的結果；等 7.2） [@frontend-developer]
- [x] 7.4 定稿卡：`RV/final-card.tsx`、`remaining-units.tsx`、`result-rows.tsx`、`conflict-chain.tsx`，由 `RV/review-unit.tsx` 接上；`RV/review-status-track.tsx`、`review-flow-sheet.tsx` 收 `route`。剩餘 0 的標題與說明讀 `common` 現有的那一份。先寫失敗的 `RV/final-card.test.tsx`：`[04-02-S184]`、`[04-02-S186]`、`[04-02-S187]`（兩種、兩種語言）、`[04-02-S188]`、`[04-02-S189]`、`[04-02-S206]`、`[04-02-S233]`、`[04-02-S234]`、`[04-02-S339]`、`item` 是 `null` 時只寫輸出類型；`RV/review-status-track.test.tsx` 加「兩條走過的路」與不認得的值；`RV/review-flow-sheet.test.tsx`：`[04-02-S470]`（兩種語言；字照規格，加進 `annotationWorkspace` 語言檔）。驗證：以上、`RV/review-unit.test.tsx`；`node scripts/check-component-reuse.mjs`；「前端檢查」（D6；等 7.3） [@frontend-developer]
- [x] 7.5 自己送出的審核與修改：`RV/submitted-review-card.tsx`；`RV/review-card.tsx` 的起始值與決策可以從外面給；`RV/unsaved-reviews.ts` 收改到一半的內容。先寫失敗的 `RV/submitted-review-card.test.tsx`：`[04-02-S243]`、未填寫理由、只有「修正」寫修正值；`RV/review-unit.test.tsx`：`[04-02-S332]`（兩種）、`[04-02-S471]`（兩種、兩種語言；卡在說明下面，取代只有原答案的那一張，內容來自回應的 `review` 與 `answer`，沒有兩顆按鈕）；`APP/annotation-workspace-page.review-change.test.tsx`：「帶出的是自己送出的」「取消什麼都不寫」「改到一半關閉頁籤會問」、沒有存草稿的請求、`A`、`B` 有作用。依實作校正 `docs/diagrams/architecture/frontend-routes.mdx`，拿掉本單的「規劃」。驗證：以上、`APP/annotation-workspace-page.review-unsaved.test.tsx`（不改）、「標記員沒有變」；`pnpm check:specs`；「前端檢查」（A6、A7；等 7.4） [@frontend-developer]

## 8. 關卡：前端審查

- [ ] 8.1 併入最新的 `origin/main`，「前端檢查」、契約零差異、`pnpm check:specs`；CI 全部 `success`。主 session 以 `codex exec` 審查群組 7，特別看：後果提示和真的結果會不會不同、送的是不是同一份快照、草稿和送出的先後、結果回來時換了單位、定稿卡有沒有第二個出口、主控台有沒有內容、標記員的畫面有沒有變。驗證：PR 上有審查留言，沒有未解決的 Critical 或 High；**通過之前不開始群組 9**（留著：由主 session 在 Codex 複查結束、推上去的 CI 全綠之後勾） [@frontend-developer]

## 9. E2E 與原型對照

- [x] 9.1 `e2e/shared/annotation-review.ts`（#1228 建）加「選決策並送出審核」「替一個回合送完全部審核」，都走畫面或真的端點。新增 `e2e/annotation/annotation-review-submission.spec.ts`：`[04-02-S178]`、`[04-02-S207]`、`[04-02-S388]`、`[04-02-S409]`（兩種、兩種語言）、`[04-02-S431]`（三種、兩種語言，兩個瀏覽器分頁）、試標最後一個單位送出後任務變成等待 IAA 確認、「送出後清單的那一列跟著變」（回到清單：審核狀態、動作、最後動作與累計耗時、篩選與筆數）。把 `reviewUnit` 換成真的送出，`annotation-review-list-layout.spec.ts`、`annotation-review-unit.spec.ts`、`annotation-answer-lock.spec.ts` 重跑、斷言不改；沒有人用之後拿掉 `e2e/shared/task_db.py` 的 `review-unit` 指令。驗證：以自己的埠、`--repeat-each=3` 通過；`pnpm --filter e2e test:static`（等 8.1） [@frontend-developer]
- [x] 9.2 新增 `e2e/annotation/annotation-review-change.spec.ts`：`[04-02-S244]`、流程抽屜的路線、離冊的人看到的那一張卡、「三種寬度都送得完」（1024 另驗一次）、「只用鍵盤送出」；標記員在另一個瀏覽器看到鎖定。驗證：同 9.1（等 9.1） [@frontend-developer]
- [x] 9.3 `e2e/task-management/single-annotator.spec.ts`：試標回合改由他真的送出審核結束，拿掉 `finishRound` 與它的說明；正式標記的部分接著審完，按「標記完成」，**沒有確認視窗**，任務是已完成：`[03-03-S455]`（(3)）。其他用 `finishRound` 準備畫面的檔案不動（A4）。驗證：該檔 `--repeat-each=3`；`git grep -c 'finishRound(' e2e/task-management/single-annotator.spec.ts` 是 0（Q1；等 9.2） [@frontend-developer]
- [x] 9.4 校正 `style-map.json` 的前端 selector、網址與步驟，啟動自己的前後端，跑 `node scripts/compare-prototype-impl.mjs openspec/changes/annotation-review-submission/style-map.json --frontend <網址>`，除了 ui 的例外表沒有其他差異；量不到的照 ui §版面與控制項對照 逐條看，375、768、1024、1470，淺色與深色、中文與英文；S470、S471 兩個畫面和 #1491 的原型對一次。驗證：結束碼 0，回報輸出（等 9.3） [@frontend-developer]
- [x] 9.5 清單的後端測試換成真的送出（從 #1478 移交，只改 `backend/tests/`）：`IT/test_review_list*.py` 與 `BT/support/review_world.py` 以 `review_unit` 準備的爭議中與已定稿，改用 `BT/support/review_sending.py` 的 `really_review`；量大的、較早的一輪，與要仲裁才定稿的（留給 #1350）照舊用準備的。`IT/test_review_list_activity.py` 先加一則：真的送出前後，那一列的審核狀態、最後動作與累計耗時、篩選與筆數。驗證：這些檔案兩輪，既有的斷言不改；「後端檢查」（等 9.4） [@backend-developer]

## 10. 最後核對

- [ ] 10.1 併入最新的 `origin/main`，照 D §和其他單的重疊 逐列對齊；MODIFIED 的條文和主規格逐條比。本機執行並回報摘要：「後端檢查」、契約零差異、「前端檢查」、`pnpm --filter e2e test:static`、`pnpm test:scripts`、`pnpm check:specs`、`pnpm check:er`、`pnpm check:scenarios --page 04-02,03-03,06-01,06-02`、`pnpm exec openspec validate annotation-review-submission --strict`；`git diff --name-only origin/main...HEAD` 沒有 `docs/specs/`（模組索引的實作進度除外：`04-annotation`、`03-task-management`、`06-admin`）、`design/prototype/`、`design/system/tokens/`。群組 9 的改動交主 session 以 `codex exec` 看過（留著：由主 session 在 Codex 複查結束、推上去的 CI 全綠之後勾） [@backend-developer]
- [ ] 10.2 以 PR 的 CI 證明本機沒有跑的全部測試並回報每個 job 的連結：`backend-sqlite`、`backend-postgres`（0 skipped）、`backend-redis`、`coverage`、`frontend`、E2E 的各段、`api-contract`、`compose`、`scenario-coverage`。驗證：全部 `success`；有偶發失敗要查出原因，不靠重跑過關（留著：由主 session 在 Codex 複查結束、推上去的 CI 全綠之後勾） [@backend-developer]

## 54 條的主責測試

48 條加重跑的 6 條（＊）。沒有寫規格編號的是 04-02；△ 是只驗一部分的 4 條，接手見 `clarification.md`。

| 在哪裡驗 | task | 檔案                                                        | 編號                                      | 條數 |
| :------- | :--- | :---------------------------------------------------------- | :---------------------------------------- | ---: |
| 後端     | 3.1  | `BT/unit/task/test_answer_diff.py`                          | S101＊                                    |    1 |
| 後端     | 4.1  | `IT/test_review_submission.py`                              | S177、S212、S216△、S221                   |    4 |
| 後端     | 4.1  | `IT/test_review_submission_access.py`                       | 06-02-S45                                 |    1 |
| 後端     | 3.3  | `IT/test_review_actionable.py`                              | S185                                      |    1 |
| 後端     | 4.5  | `IT/test_review_round_end.py`                               | 03-03-S197＊△、03-03-S202＊△、03-03-S329  |    3 |
| 後端     | 5.3  | `IT/test_review_submission_members.py`                      | S367、S425、06-01-S77                     |    3 |
| 後端     | 5.3  | `IT/test_review_numbers.py`                                 | 03-03-S174、03-03-S326                    |    2 |
| 前端     | 7.1  | `RV/submit-consequence.test.tsx`                            | S190–S197、S199                           |    9 |
| 前端     | 7.2  | `APP/annotation-workspace-page.review-submit.test.tsx`      | S32、S174、S175、S176、S430               |    5 |
| 前端     | 7.3  | 同上                                                        | S179–S183                                 |    5 |
| 前端     | 7.4  | `RV/final-card.test.tsx`                                    | S184、S186–S189、S206＊、S233、S234、S339 |    9 |
| 前端     | 7.4  | `RV/review-flow-sheet.test.tsx`                             | S470                                      |    1 |
| 前端     | 7.5  | `RV/submitted-review-card.test.tsx`、`review-unit.test.tsx` | S243、S332＊、S471                        |    3 |
| E2E      | 9.1  | `e2e/annotation/annotation-review-submission.spec.ts`       | S178、S207、S388、S409、S431              |    5 |
| E2E      | 9.2  | `e2e/annotation/annotation-review-change.spec.ts`           | S244                                      |    1 |
| E2E      | 9.3  | `e2e/task-management/single-annotator.spec.ts`              | 03-03-S455＊△                             |    1 |
| 合計     |      |                                                             |                                           |   54 |
