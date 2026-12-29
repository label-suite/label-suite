# Tasks

依據：行為看 `specs/`，做法看 [design.md](./design.md)（下稱 D）與 [system-design.md](./system-design.md)（下稱 sd），欄位看 [api-contract.md](./api-contract.md)（下稱 ac），畫面看 [ui-design.md](./ui-design.md)（下稱 ui），裁定看 [clarification.md](./clarification.md)（Qn、Pn、An）。

## 怎麼分工

| 線   | 群組    | 只改這些                                                                                                                                    | 什麼時候開始            |
| :--- | :------ | :------------------------------------------------------------------------------------------------------------------------------------------ | :---------------------- |
| 後端 | 1       | 契約：`backend/`、`openapi.json`、`frontend/src/api/generated/`                                                                             | 先做                    |
| 後端 | 2、3、4 | `backend/`、`docs/diagrams/`（`frontend-routes.mdx` 除外）、`scripts/`、`critical-coverage.json` 的後端清單                                 | 群組 1 之後，依序       |
| 前端 | 5、6、7 | `frontend/src/`（`api/generated/` 除外）、`design/system/`（原型與 token 除外）、`frontend-routes.mdx`、`critical-coverage.json` 的前端清單 | 群組 4 完成之後，依序   |
|      | 8       | 關卡，不改功能                                                                                                                              | 2 到 7 都完成之後       |
| 前端 | 9、10   | `e2e/`、本 change 的 `style-map.json` 與 `ui-design.md` 的數值，與審查要修的前端                                                            | 關卡 8.1 通過之後，依序 |
|      | 11      | 不改功能，只檢查                                                                                                                            | 全部完成後              |

一個 worktree，**同時只有一位**，照群組的編號做（`AGENTS.md` §SDD Workflow）。以路徑 `git add`，不用 `git stash`。每個 task 的檢查通過就提交一次。前端做到一半發現契約要改時停下來：後端改 `api-contract.md`、程式並重新產生，提交之後前端再接。

共同約定：

- **路徑**：`TK/` 是 `backend/app/modules/task/`，`BT/` 是 `backend/tests/`，`IT/` 是 `backend/tests/integration/task/`，`AW/` 是 `frontend/src/features/annotation/annotation-workspace/`，`RV/` 是 `AW/review/`，`AL/` 是 `frontend/src/features/annotation/annotation-list/`，`AC/` 是 `frontend/src/components/answer-controls/`，`PG/` 是 `frontend/src/pages/annotation-annotation-workspace/`，`APP/` 是 `frontend/src/app/`。語言檔在 `frontend/src/lib/i18n/locales/{zh-TW,en}/`，字面照 ui §字面
- **TDD**：先寫失敗的測試，確認紅燈是因為行為還沒做，再實作。同一個 task 交付測試與實作；每次提交之後分支上沒有紅的測試
- **編號**：寫在測試標題的開頭（`[04-02-S<n>]`），一個編號只由一個 task 的一則測試主責，見最後的對照表。前面的單標過、這次才驗到剩下一半的（S45、S168、S313、07-01-S03、S104、03-02-S254），在主責的 task 把標記移過來，原來的測試留著、只拿掉編號。補充的測試只寫 Scenario 名稱
- **兩輪**：同一組後端測試跑 `cd backend && uv run pytest -n 2 <檔案>` 與 `cd backend && TEST_DATABASE_URL=postgresql+asyncpg://... uv run pytest -n 2 <檔案>`（本機 `docker run postgres:16`），PostgreSQL 那一輪 0 skipped
- **後端檢查**：`cd backend && uv run ruff check . && uv run ruff format --check . && uv run mypy --strict app tests/support && uv run lint-imports && uv run pytest -m lint -p no:xdist tests/lint && uv run pytest tests/unit/test_size_limits.py`
- **前端檢查**：`pnpm --filter frontend lint && pnpm --filter frontend typecheck && pnpm --filter frontend build`
- **跑指定的前端測試**：`cd frontend && pnpm exec vitest run --maxWorkers=2 <檔案>`
- **標記員沒有變**：改到共用檔案的前端 task 都另跑 `src/features/annotation`、`src/components/answer-controls` 與 `src/app/annotation-workspace-page*.test.tsx`，既有的斷言一條都不改
- **E2E 用自己的埠，一次一個檔案**：`E2E_BASE_URL=http://localhost:5283 E2E_API_URL=http://localhost:8283 pnpm --filter e2e exec playwright test --trace=off <檔案>`，先確認沒有人用。寄信的替身固定在 4319，別的 worktree 正在跑 E2E 時等它結束
- **契約零差異**：`pnpm api:sync` 之後 `git status --porcelain -- backend/openapi.json docs/diagrams/architecture/api.openapi.json frontend/src/api/generated` 沒有輸出
- **完整的測試只在 CI 跑**。本機只跑 task 列出的檔案
- 讀內容的檔案寫好的那個 task 就加進 `critical-coverage.json` 的 `answer-isolation`；漏列時 `BT/lint/test_answer_isolation_paths.py` 會失敗
- 假資料的記號用 `CANARY-` 開頭。不在 worktree 建置文件站，文件只跑 `pnpm check:specs`

## 1. 契約先定

- [x] 1.1 併入最新的 `origin/main`，只看 `ea02d6192` 之後的變動（規劃在 2026-12-28 已照那一版對過）：規格 04-02、04-01、07-01 的 75 列；`specs/` 的 MODIFIED 和 `openspec/specs/` 逐條比；sd §分層與類別「沿用、不改」的函式還在。把「相同／不同」寫進 issue #1228；不同就停下回報，不自己轉接。驗證：`pnpm exec openspec validate annotation-review-unit --strict`；`cd backend && uv run alembic heads` 只有一個，本單不動它 [@backend-developer]
- [x] 1.2 五個端點的型別、授權與錯誤：`TK/schemas/review_workspace.py`、`TK/router/review_workspace.py`、`TK/router/common.py` 的 `REVIEW_GRANT`、`TK/errors.py` 的三個 `409` 與兩種語言的訊息；body 授權之後才以 `read_json_body` 讀，上限 256 KiB，超過用現有的 `AnnotationRequestTooLargeError`。service 先只丟 `NotFoundError`，不丟 `NotImplementedError`，外洩掃描才跑得完。先寫失敗的 `IT/test_review_authorization.py`：「每一種進不來的人」與 `422`、`413` 的形狀；`BT/unit/task/test_review_schemas.py` 鎖住五個回應的欄位、可不可以是空值，並確認標記員的回應沒有多欄位。同一次把五個 `operationId` 登記進 `BT/support/leak_calls.py`（路徑的作用角色依操作換成 `reviewer`，`Target` 多一個單位）。接著 `pnpm api:sync`，產生的契約與型別一起提交，逐欄核對 `api-contract.md`。驗證：以上兩輪；`BT/integration/test_dataset_leak_scan.py` 兩輪；`cd backend && uv run pytest tests/unit/test_openapi.py tests/unit/test_openapi_components.py tests/unit/test_openapi_tags.py`；`pnpm --filter frontend typecheck`；「後端檢查」（D1、D11） [@backend-developer]
- [x] 1.3 兩邊共用的差異比對案例 `BT/contracts/answer_diff_cases.json`：一例給形狀、兩份作答、各段或各則文字、期望的差異項與它的文字；含每一種作答形狀、項目對、對話串、沒有位置、😀、只換順序、兩邊無法判定。先寫失敗的 `BT/unit/task/test_answer_diff_cases.py`：每一份作答都過得了 `check_answer_payload`、少一種形狀就失敗。驗證：該檔與「後端檢查」（D5；等 1.2） [@backend-developer]

## 2. 後端：不讀資料庫的規則

- [x] 2.1 差異比對：`TK/answer_diff.py`，合併鍵用 `TK/answer_values.py` 現有的 `merge_key`、`answer_entries`，不另寫；`TK/answer_revision.py` 加 `review_revision`。先寫失敗的 `BT/unit/task/test_answer_diff.py`：`[04-02-S218]`、`[04-02-S219]`、`[04-02-S294]`、`[04-02-S295]`、`[04-02-S296]`、`[04-02-S305]`、`[04-02-S333]`、`[04-02-S334]`、`[04-02-S335]`、`[04-02-S336]`、`[04-02-S352]`、`[04-02-S353]`、「只換順序是相同」「無法判定的比法」「虛構的輸出類型照樣比」；指紋和順序無關、改了無法判定的理由會變；`BT/unit/task/test_answer_revision.py` 加「雜湊看不出版本」。驗證：以上、現有的 `BT/unit/task/test_answer_values.py`（不改）；「後端檢查」（D5、D10） [@backend-developer]
- [x] 2.2 六個分支與草稿的內容：`TK/review_branch.py`、`TK/decision_payload.py`。先寫失敗的 `BT/unit/task/test_review_branch.py`：「判斷的順序」走遍每一種組合、重新加入的人落在未指派、可以審而狀態不是待審時丟錯；`BT/unit/task/test_decision_payload.py`：只還原指紋相符的、個數、取消的不在裡面、看不懂的舊內容不還原也不報錯。`BT/support/review_units.py` 的 `add_review_draft` 改用真的形狀。驗證：以上與用到它的 `IT/test_review_draft_release.py`、`test_review_assignment_isolation.py` 兩輪；「後端檢查」（D4、D6；等 2.1） [@backend-developer]
- [x] 2.3 可以選的實體：`TK/review_entities.py`。先寫失敗的 `BT/unit/task/test_review_entities.py`：三處合起來去重、兩段各找一次、已被占用的略過、找不到就沒有位置、對話串恰好一次才放、宣告的起訖取完就丟、其他形狀略過、受審的三元組不變。驗證：該檔與「後端檢查」（sd §純關係任務的實體；等 2.2） [@backend-developer]

## 3. 後端：五個端點

- [x] 3.1 把輸出類型設定與題目欄位的組裝從 `TK/service/annotation_workspace.py` 搬到 `TK/service/workspace_parts.py`，不改行為。驗證：`BT/unit/task/test_annotation_workspace_schemas.py`、`IT/test_annotation_workspace_*.py`、`IT/test_workspace_*.py` 兩輪，斷言一條都不改；契約零差異；「後端檢查」（sd V11） [@backend-developer]
- [x] 3.2 他是誰、標記員怎麼稱呼：`TK/repository/review_viewers.py`、`TK/service/review_viewer.py`、`TK/service/member_directory.py` 的 `annotator_names`、`backend/app/modules/account/service/member_accounts.py` 的 `code` 屬性。先寫失敗的 `IT/test_review_viewer.py`：在不在名冊、是不是仲裁者、帳號審過、重新加入的人、自己還沒送出的那幾筆（沒動過、只存草稿、已送出、被排除、別的回合），並和 `HistoryRepository.units_of_items` 的 `open_work` 逐例相同；`IT/test_review_annotator_names.py`：「四種標記員」的資料面、使用中的短碼每次相同、和刪除之後的不同。驗證：兩輪；帳號模組既有的測試不改；「後端檢查」（Q3；等 3.1） [@backend-developer]
- [x] 3.3 他那一份：`TK/repository/reviewer_share.py`，順序只用 `review_units`。先寫失敗的 `IT/test_reviewer_share.py`：「只列他的單位」、一頁、排第幾、第一個能開的、筆數與已送出、一筆在左欄幾列、被排除的不算、分頁的邊界。驗證：兩輪；「後端檢查」（sd §左欄有哪些；等 3.2） [@backend-developer]
- [x] 3.4 外框：`TK/service/review_workspace.py` 的 `open`、`TK/repository/review_guidelines.py`、`TK/service/item_texts.py` 的 `unit_headers`。用 `id` 還是列號取自 `SearchTextRepository.named_by_id`。先寫失敗的 `IT/test_review_workspace_open.py`：「網址的每一種」「一個單位都沒有」、每一個都要先送出自己的、「有一筆的 id 不能用」、沒有準備好的顯示列號、兩組說明、筆數與已送出。每一種都斷言先送出自己的在找標記員之前。驗證：兩輪；`IT/test_annotation_item_*.py` 不改；「後端檢查」（D2、D7；等 3.3） [@backend-developer]
- [x] 3.5 左欄：`ReviewWorkspaceService.units`。先寫失敗的 `IT/test_review_workspace_units.py`：分組跨頁、每一組的人數不隨頁變、「停用的列只有該有的」（鎖住恰好有哪些鍵）、三種單位都在、筆數等於外框的、對話串的則數與人數、查詢次數固定。驗證：兩輪；「後端檢查」（等 3.4） [@backend-developer]
- [x] 3.6 一個單位：`ReviewWorkspaceService.unit`、`TK/service/reviewed_answer.py`、`TK/repository/annotation_work.py` 的 `submitted_record`、`TK/repository/review_drafts.py` 的 `find`、`TK/service/item_texts.py` 的 `declared_values`。先寫失敗的 `IT/test_review_workspace_unit.py`：「每一種畫面拿得到的」「記號看不出改過幾次」「自己標的那一筆歸自己審」「對話串一則一則給」「標記員還沒送出的內容不給」「讀到一半有人動作」；`IT/test_review_entities_sources.py`，都經真的匯入與路由：「三處合起來給一份實體」（四種）「宣告的實體在兩段都找到」「宣告的實體兩段都找不到」「宣告的實體只在一段找到」「對話串裡出現好幾次的不猜」「有實體辨識時不讀宣告的欄位」（監聽送往資料庫的參數）。驗證：兩輪；「後端檢查」（D6、D10；等 3.5） [@backend-developer]
- [x] 3.7 存草稿：`TK/service/review_drafts.py`、`TK/repository/review_drafts.py` 的 `save`，步驟照 sd §存一次：四種拒絕先以只讀決定，再開寫入的交易，`lock_unit` 是它的第一句，鎖住之後以同一組函式再查一次。先寫失敗的 `IT/test_review_drafts.py`：存、改理由、「取消也存得下來」「每一種不能存的單位」「重送同一份不算衝突」「換人又換回來後舊的記號無效」、只有改過的那一種不還原而且個數是 1、500 與 501 個字、落單的代理字元、內容相同不多寫、帶舊的答案記號照存而下次不還原。驗證：兩輪；`BT/lint/test_review_draft_access.py` 不放寬；「後端檢查」（D3、D4；等 3.6） [@backend-developer]
- [x] 3.8 說明檔案：`TK/service/review_guideline.py`，開檔案用現有的 `GuidelineFileOpener`、`GuidelineFileResponse`，標記員的 `TK/service/annotation_guideline.py` 不改。先寫失敗的 `IT/test_review_guideline_files.py`：「兩組檔案各讀一次」「審核員讀檔案的規則相同」、儲存故障、斷線後檔案有關。驗證：該檔與 `IT/test_annotation_guideline_files.py`、`test_annotation_guideline_isolation.py` 兩輪；契約零差異；「後端檢查」（等 3.7） [@backend-developer]

## 4. 後端：證明、量測與文件

- [x] 4.1 先送出自己的，三處都一樣：先寫失敗的 `IT/test_review_own_item_first.py`：「三個操作說的都一樣」（五種單位乘三個操作，逐字相同、沒有寫入，紀錄檔沒有內容）、「送出之後照常」。另故意把檢查移到看單位之後，確認會紅，不提交。驗證：兩輪；「後端檢查」（D2） [@backend-developer]
- [x] 4.2 同時發生，兩種資料庫都用兩條真的連線（SQLite 用磁碟上的檔案）：先寫 `IT/test_review_draft_race.py`：「兩條連線同時存」（第一次存、都帶舊記號）、換人與存草稿的兩種先後、標記員送出不等存草稿、第一份草稿與送出審核（用 `BT/support/review_units.py` 的替身）、「拒絕不必等別人的寫入」（另一條連線拿著單位不放，兩種拒絕都要在放開之前回來）、「檢查之後才被指派標記」（停在兩段之間）。用另一條連線拿著鎖控制先後，不用睡；每一則有時限。驗證：兩輪各連跑 10 次；把 `lock_unit` 換成只讀的鎖時 SQLite 會紅、拿掉記號的比對時會紅、把 `lock_unit` 移到檢查之前時「拒絕不必等」會紅、拿掉鎖住之後的重查時「剛被指派」會紅，都試過、不提交，寫在 PR（D3；等 4.1） [@backend-developer]
- [x] 4.3 別人看不出來：先寫失敗的 `IT/test_review_draft_blind.py`：`[04-02-S222]`，存之前與存之後，另一位審核員、仲裁者、專案負責人、標記員各讀工作區、清單與成員管理，並以 `HistoryReader.timeline`、`activity` 讀歷程，逐字相同；`last_activity_at` 不變；歷程、稽核都沒有新列；`REVIEW_STANDINGS` 在存之前與之後都說「單位指派給他」。驗證：兩輪；`IT/test_history_reader_*.py` 不改（sd V8；等 4.2） [@backend-developer]
- [x] 4.4 誰拿得到什麼與答案隔離：先寫失敗的 `IT/test_review_access_matrix.py`，照 ac §誰拿到什麼 每一格一次，列出拿到的鍵；`IT/test_review_isolation.py`：`[04-02-S313]`、`[03-02-S254]`（以 `BT/support/annotation_world.py` 的兩份資料集，五個操作、每一個單位、每一種拒絕、兩種語言逐字比對，**比對前不得排序**；兼任專案負責人再一次）、「比對真的抓得到差異」（兩個常駐的反例，不改產品的程式）、「兼任的人看到的相同」。`BT/support/leak_scan.py` 的 `MAY_SELECT` 只替 `getReviewWorkspaceUnit`、`updateReviewDraft` 放行草稿的 `decision_payload`，先在 `BT/unit/test_leak_scan_rules.py` 寫失敗的反例（另外三個取它、這兩個取送出過的審核內容、任何一個取分類清單）；`BT/integration/test_dataset_leak_scan.py` 讓受派的審核員走到五個操作。驗證：兩輪；「後端檢查」（D7、D10；等 4.3） [@backend-developer]
- [x] 4.5 靜態檢查：把 `BT/lint/test_annotation_list_readers.py` 沿著匯入找檔案的那一段搬到 `BT/support/reader_reach.py`，再寫 `BT/lint/test_review_readers.py`：「審核讀受審的答案只有一處」的三種樣本與現有的程式；標記員那一側的規則與名單不放寬，多擋一項「用到審核的程式」。`BT/lint/test_answering_no_type_names.py` 的 `BACKEND` 加本單的檔案。驗證：以上；「後端檢查」（sd V11、D10；等 4.4） [@backend-developer]
- [x] 4.6 不看輸出類型的名稱：先寫失敗的 `IT/test_review_new_output_type.py`（清單多一種虛構的，外框、單位、存草稿與差異都有它）。驗證：兩輪；「後端檢查」（D10；等 4.5） [@backend-developer]
- [x] 4.7 **量**（D9）。先寫失敗的 `IT/test_review_volume.py`：「小的與大的執行做一樣多」（20 筆與 200,000 筆、50 位成員，比句數、走過的列與查詢計畫）、外框與左欄沒有掃整張表。`BT/support/volume_cases.py`、`annotation_volume.py` 與 `scripts/measure-annotation-reads.mjs` 加「審核」：200,000 筆、40 位標記員、10 位審核員各 20,000 個單位；另一種 100,000 個已定稿、1,000 個爭議中，由仲裁者讀。先在 `scripts/tests/measure-annotation-reads.test.mjs` 寫失敗的判斷。主機閒置時才量（平均負載高於核心數的一半就不量），兩種資料庫各三次、取最高。驗證：該檔兩輪；`node --test scripts/tests/measure-annotation-reads.test.mjs`；「二十萬筆都在上限內」結束碼 0，數字寫進 PR 與 sd §花多少。**任何一次超過上限就停下回報**，不自己加索引（等 4.6） [@backend-developer]
- [x] 4.8 依實作校正 `docs/diagrams/architecture/data-table-dictionary.mdx`：`annotation_review_draft.decision_payload` 的結構拿掉「規劃」。沒有表、欄或 migration。驗證：`pnpm check:er && pnpm check:specs`（等 3.7） [@dba]
- [x] 4.9 依實作校正 `docs/diagrams/architecture/` 的 `backend-modules.mdx`、`error-codes.mdx`、`endpoint-authorization.mdx`，拿掉本單的「規劃中」。重新產生 `openapi.json` 與前端型別並確認與 `api-contract.md` 一致。驗證：`pnpm check:specs`；契約零差異；`BT/integration/test_exported_document.py`；「後端檢查」（等 4.7、4.8） [@backend-developer]

## 5. 前端：規則與零件（等群組 4）

- [x] 5.1 共用的零件多收可以不給的 prop，不給時和現在相同：`AW/answering/output-block.tsx`、`control-adapters.tsx`（不問理由、可以選的實體）、`AC/relation-control.tsx`（要列出來的實體）、`AW/submission/action-row.tsx`（沒有按鈕）、`unsaved-dialog.tsx`（字與每一筆怎麼寫）、`AW/workspace-breadcrumb.tsx`、`sample-navigation.tsx`（字）；`AW/sample-column.tsx` 的外框抽成 `AW/list-column.tsx`，`AW/use-row-list.ts` 改收列的識別碼。先在各自的測試檔寫失敗的一則。驗證：以上與「標記員沒有變」「前端檢查」；`node scripts/check-component-reuse.mjs`（D8） [@frontend-developer]
- [x] 5.2 差異比對：`RV/answer-diff.ts`，比送出的形狀。先寫失敗的 `RV/answer-diff.test.ts`，讀 `backend/tests/contracts/answer_diff_cases.json` 跑全部案例（「兩邊跑同一份案例」），少跑一種形狀就失敗。驗證：該檔與「前端檢查」；暫時改掉一邊的規則確認會紅，不提交（D5；等 5.1） [@frontend-developer]
- [x] 5.3 決策的規則與沒存的內容：`RV/review-decisions.ts`、`RV/unsaved-reviews.ts`、`RV/reviewed-answer.ts`。先寫失敗的同名測試：「三種決策各改一次答案」「快捷鍵一次決定全部」的結果、「取消無法判定回到受審的答案」、一個單位一份、任務與階段分開、快照整份換或整份不換、「換回來時答案已經改過」留哪些丟哪些與個數、關頁籤要列哪幾個單位（左欄的順序、最多 5 個）、只有存好的決策時不必問、內容沒有出現在主控台。`critical-coverage.json` 的前端清單加這三個。驗證：該三檔、`node --test scripts/tests/check-critical-coverage.test.mjs` 與「前端檢查」（D8；等 5.2） [@frontend-developer]
- [x] 5.4 狀態軌與流程抽屜：`RV/review-status-track.tsx`、`RV/review-flow-sheet.tsx`；`design/system/components/review-status-track.md` 的實作路徑與 `design/system/MASTER.md`、`screen-inventory.md` 的對照。先寫失敗的 `RV/review-status-track.test.tsx`：`[04-02-S227]`、`[04-02-S228]`、`[04-02-S229]`、「還不知道走過哪一條路」、三種路線；`RV/review-flow-sheet.test.tsx`：焦點進出、`Esc`。驗證：該兩檔；`node scripts/check-component-reuse.mjs`；「前端檢查」（等 5.3） [@frontend-developer]
- [x] 5.5 原答案的文字：`RV/answer-text.tsx`。先寫失敗的同名測試：五種形狀、項目對、對話串寫出 `#n`、無法判定的理由有與沒有、很長的在框裡捲、帶記號的內容只當文字。驗證：該檔與「前端檢查」（等 5.4） [@frontend-developer]
- [x] 5.6 決策的字與清單上的那一句（Q5）：`common` 語言檔的 `annotation.reviewDecisions` 加 `accepted`、`modified`，歷程的動作不變；`frontend/src/lib/annotation-address.ts` 的 `ListNotice` 多 `own_annotation_first`、`frontend/src/features/annotation/own-annotation-first.tsx`、`AL/use-annotation-list.ts`、`annotation-list-card.tsx`、`annotation-list-view.tsx`。先寫失敗的測試：`annotation-address.test.ts`、`AL/annotation-list-card.test.tsx`：「說明記在網址上而且只給審核員」「換條件就不再說明」、朗讀一次；原本「沒有可處理」與 `history-actions.test.ts` 的測試不改。驗證：`src/lib`、`src/features/annotation`、`src/app/annotation-list-page*.test.tsx`；「前端檢查」（等 5.5） [@frontend-developer]

## 6. 前端：一個單位的畫面

- [x] 6.1 決策列與理由：`RV/decision-row.tsx`，500 字用 `AC/use-limited-text.ts`。先寫失敗的 `RV/decision-row.test.tsx`：`[04-02-S208]`、`[04-02-S209]`、`[04-02-S210]`、`[04-02-S211]`（五種、兩種語言，試標的那一行和理由欄同一次出現；(5) 先以傳入的狀態驗，6.2 接上控制項後再驗一次）、`[04-02-S420]`（打字、貼上、輸入法）、選了沒有讀螢幕讀得出來。驗證：該檔與「前端檢查」（Q1；等 5.6） [@frontend-developer]
- [x] 6.2 審核卡：`RV/review-card.tsx`，一塊一張照 `blocksOf`，修正區用 `OutputBlock`、`UnifiedBlock`；**可以選的實體用平台給的 `entities`**，不從受審的三元組或題目推。先寫失敗的 `RV/review-card.test.tsx`：`[04-02-S200]`、`[04-02-S201]`、`[04-02-S203]`（兩種）、`[04-02-S214]`、`[04-02-S215]`、`[04-02-S217]`、`[04-02-S235]`、`[04-02-S351]`、`[04-02-S419]`（清單有平台給的四個，沒有被三元組用到的也選得成主體；另一份給三個時就是三個）、`[04-02-S308]`（兩段各高亮一個）、`[04-02-S309]`（列在清單、不高亮）、`[04-02-S311]`、「無法判定的理由」「三種決策各改一次答案」「審核員勾無法判定沒有理由欄」「對話串的任務也審得了」。驗證：該檔、`BT/lint/test_answering_no_type_names.py` 與「標記員沒有變」；暫時不讀 `entities` 時 S308、S309、S311、S419 都要紅，不提交（D8、D10；等 6.1） [@frontend-developer]
- [x] 6.3 橫幅與六種畫面：`RV/unit-context.tsx`、`RV/review-unit.tsx`，只看平台給的分支。先寫失敗的 `RV/review-unit.test.tsx`：`[04-02-S223]`、`[04-02-S224]`、`[04-02-S226]`、`[04-02-S230]`、`[04-02-S231]`、`[04-02-S232]`、`[04-02-S206]`、`[04-02-S236]`、`[04-02-S332]`（兩種）、「還沒送出時橫幅只有兩項」、題目卡什麼時候留著。驗證：該檔與「前端檢查」（D6；等 6.2） [@frontend-developer]
- [x] 6.4 左欄：`RV/unit-column.tsx`、`RV/unit-group.tsx`。先寫失敗的 `RV/unit-column.test.tsx`：`[04-02-S237]`、`[04-02-S238]`、`[04-02-S239]`、`[04-02-S241]`、同名與已刪除的寫法、「一組被切在兩頁」「只用鍵盤走左欄」；`AW/sample-column.test.tsx`：`[04-02-S242]`。驗證：該兩檔與「前端檢查」（等 6.3） [@frontend-developer]

## 7. 前端：接起來的頁面

- [x] 7.1 讀取：`RV/review-reads.ts`、`RV/use-review-workspace.ts` 把讀取折成畫面狀態，快取鍵用 `AW/annotation-workspace-cache.ts`。先寫失敗的 `RV/use-review-workspace.test.tsx`：照 ac 的錯誤表逐列、「連續換單位只畫最後一個」、失去角色與先送出自己的之後快取裡什麼都沒有、「舊的決策不會配上新的記號」（背景重讀到新的 `answer.revision`，答案、記號、決策、修正內容與草稿的記號都還是原本那一份；**由這一則主責**）、重讀只有一次。加進 `critical-coverage.json` 的前端清單。驗證：該檔、`src/lib/i18n`、「標記員沒有變」（D1） [@frontend-developer]
- [x] 7.2 存草稿：`RV/use-decision-draft.ts`。先寫失敗的同名測試（假的時鐘）：打字停下才存、離開欄位與換單位馬上存、一個單位一次一個請求、5、15、30、60 秒再試、網路恢復馬上試、「不確定有沒有存入時不會誤判」、別的視窗較新之後不再試、「背景重讀不會蓋掉別的視窗」、存草稿送的是快照的記號、被拒絕時重讀並丟掉、「只有改過的那一種要重新做」的通知只說一次、「重新整理後修正過的那幾種要重來」。驗證：該檔與「前端檢查」（D4；等 7.1） [@frontend-developer]
- [x] 7.3 頁面接起來：`RV/review-workspace-view.tsx`、`RV/use-decision-shortcuts.ts`、`PG/reviewer-workspace.tsx`；`PG/annotation-workspace-page.tsx` 依角色二選一，標記員那一支搬到 `PG/annotator-workspace.tsx`；`APP/annotation-workspace-shortcuts.ts`、`APP/router.tsx`。先寫失敗的 `APP/annotation-workspace-page.review.test.tsx`：`[04-02-S204]`、`[04-02-S205]`、`[04-02-S331]`、`[04-02-S337]`（兩種，沒有存草稿的請求）、`[04-02-S12]`、`[04-02-S14]`、`[04-02-S15]`、`[04-02-S45]`、`[04-02-S387]`、`[04-02-S31]`、`[04-02-S168]`、`[07-01-S51]`、「不該觸發的時候」「審核員回到自己的清單」「換審核單位時兩個值一起換」「審核員在標記工作區的瀏覽器標題」「開著的時候不自己換」「沒存下來時不說會自動存」。驗證：該檔、`src/app/router.test.tsx`、`src/app/app-shell-layout.sidebar-roles.test.tsx`、`src/features/app-shell`、「標記員沒有變」（D8；等 7.2） [@frontend-developer]
- [x] 7.4 兩組說明：`AW/task-guide.tsx`、`guideline-column.tsx`、`guideline-drawer.tsx`、`guideline-file-list.tsx`、`guideline-files-context.ts`、`use-guideline-file.ts` 收一到兩組與讀哪一個端點。先寫失敗的測試，放 `APP/annotation-workspace-page.review-guides.test.tsx`：`[04-02-S381]`、兩組的檔案各讀自己的端點、沒有內容的那一區不出現。驗證：該檔、`src/app/annotation-workspace-page.guideline.test.tsx`（不改）、「標記員沒有變」（等 7.3） [@frontend-developer]
- [x] 7.5 關頁籤：`PG/use-workspace-unsaved.ts`、`APP/app-root.tsx` 多看 `RV/unsaved-reviews.ts`。先寫失敗的 `APP/annotation-workspace-page.review-unsaved.test.tsx`：`[04-02-S416]`、`[04-02-S417]`（四種、(3) 兩種原因、兩種語言）、「關了不會不見的就不問」（含非作用中的頁籤與「全部關閉」）、「放棄變更只丟掉沒存的」、登入結束時清掉。驗證：該檔、`src/app/app-root.tabs.test.tsx`、`src/app/annotation-workspace-page.unsaved.test.tsx`（不改）（D8；等 7.4） [@frontend-developer]

## 8. 關卡：第一次審查

- [x] 8.1 併入最新的 `origin/main`，跑「後端檢查」「前端檢查」、契約零差異、`pnpm test:scripts`、`pnpm check:specs`、`pnpm check:er`，推上草稿 PR，CI 全部 `success`，`coverage` job 的 `answer-isolation` 前後端都不低於 90%；再由主 session 以 `codex exec` 審查，特別看：先送出自己的三處有沒有先看到單位或先等鎖、舊決策會不會配上新的記號、別人看不看得出他有動作、記號說不說得出次數、兩個視窗與換人、掃描的放行、宣告欄位什麼時候會讀、兩份差異比對、標記員的回應與畫面有沒有變。Critical 與 High 由寫那段程式的角色修好、重審。驗證：PR 上有審查留言，沒有未解決的 Critical 或 High；**通過之前不開始群組 9**（D11） [@backend-developer]

## 9. E2E（依序）

- [x] 9.1 準備資料與最短的一則：新增 `e2e/shared/annotation-review.ts`（以產品的操作建立任務、標記員以 `e2e/shared/annotation-submission.ts` 真的送出、單位由平台分派，含同一筆兩位同名與一位已刪除帳號的標記員、對話串；以網址開啟單位、選決策、改答案的操作）；`e2e/shared/task_db.py` 只加「把一個單位改派給另一位審核員」與「把單位寫成爭議中或已定稿」，防護不變。新增 `e2e/annotation/annotation-review-draft.spec.ts` 的 `[04-02-S220]`。驗證：每一種準備各做一次並以端點讀回；該則 `--repeat-each=3` 通過；`pnpm --filter e2e test:static` [@frontend-developer]
- [x] 9.2 新增 `e2e/annotation/annotation-review-unit.spec.ts`：`[04-02-S19]`、`[04-02-S25]`（用 `e2e/shared/tab-history.ts`，上一頁停在目前的單位、頁籤數不變）、`[04-02-S26]`、`[04-02-S240]`（五種、兩種語言；換一筆與重新整理後短碼相同）、`[04-02-S379]`、`[04-02-S386]`（三種、兩種語言，另檢查收到的資料）、`[07-01-S03]`、`[07-01-S104]`（(4) 審核員在工作區）；帶記號的受保護欄位不在畫面、網址與瀏覽器儲存。驗證：以自己的埠、`--repeat-each=3` 通過（等 9.1） [@frontend-developer]
- [x] 9.3 同檔 `annotation-review-draft.spec.ts` 加 `[04-02-S418]`（真的斷線與兩個瀏覽器分頁；兩種語言）、開著的時候改派後按 `A`、開著的時候標記員改了答案再切回頁籤、存、重新載入、對話串改一則再重新整理。驗證：同 9.2（等 9.2） [@frontend-developer]
- [x] 9.4 新增 `e2e/annotation/annotation-review-layout.spec.ts`：`[04-02-S202]`（兩種標籤個數、三種寬度，逐顆量高與面積）、`[04-02-S213]`（三種寬度，中文與英文；量兩組與兩個理由欄的位置，每組三顆同一行而且一樣高，按鈕裡的字最多兩行、沒有被切掉）、「三種寬度都審得完」，1024 另驗一次。vitest 沒有版面，這兩條只在這裡證明。驗證：同 9.2（等 9.3） [@frontend-developer]

## 10. 原型對照與第二次審查

- [x] 10.1 校正 `style-map.json` 的前端 selector 與打開畫面的步驟（#776 之前清單是空的，以網址直接開），啟動自己的前後端，跑 `node scripts/compare-prototype-impl.mjs openspec/changes/annotation-review-unit/style-map.json --frontend <網址>`，除了 ui 的例外表沒有其他差異；量不到的照 ui §版面與控制項對照 逐條看，1440 與 390、淺色與深色、中文與英文。依實作校正 `docs/diagrams/architecture/frontend-routes.mdx`，拿掉本單的「規劃」。驗證：結束碼 0，回報輸出；`pnpm check:specs` [@frontend-developer]
- [x] 10.2 **第二次審查。** 本機檢查與 CI 同 8.1；主 session 以 `codex exec` 審查群組 9、10 與第一次之後的差異，特別看：換單位與改派時殘留什麼、草稿的再試、關頁籤問不問、標記員的畫面有沒有變、理由欄的說明有沒有和它同時出現。驗證：PR 上有審查留言，沒有未解決的 Critical 或 High（D11） [@frontend-developer]

## 11. 最後核對

- [ ] 11.1 併入最新的 `origin/main`，照 D §和其他單的重疊 逐列對齊；MODIFIED 的條文和主規格逐條比，只差本單改的字。本機執行並回報摘要：「後端檢查」、契約零差異、「前端檢查」、`pnpm --filter e2e test:static`、`pnpm test:scripts`、`pnpm check:specs`、`pnpm check:er`、`pnpm check:scenarios --page 04-02,07-01,03-02`、`pnpm exec openspec validate annotation-review-unit --strict`；`git diff --name-only origin/main...HEAD` 沒有 `docs/specs/`（模組索引的實作進度除外）、`design/prototype/`、`design/system/tokens/`（留著：由主 session 在合併前以 pull request 的 CI 確認） [@backend-developer]
- [ ] 11.2 以 PR 的 CI 證明本機沒有跑的全部測試並回報每個 job 的連結：`backend-sqlite`、`backend-postgres`（0 skipped）、`backend-redis`、`coverage`、`frontend` 與 E2E 的各段、`api-contract`、`compose`、`scenario-coverage`。驗證：全部 `success`；有偶發失敗要查出原因，不靠重跑過關（留著：由主 session 在合併前以 pull request 的 CI 確認） [@backend-developer]

## 75 條的主責測試

沒有寫規格編號的是 04-02；＊是只驗一部分的 4 條。

| 在哪裡驗         | task     | 檔案                                                    | 編號                                                                   | 條數 |
| :--------------- | :------- | :------------------------------------------------------ | :--------------------------------------------------------------------- | ---: |
| 後端 unit        | 2.1      | `BT/unit/task/test_answer_diff.py`                      | S218、S219、S294、S295、S296、S305、S333、S334、S335、S336、S352、S353 |   12 |
| 後端 integration | 4.3      | `IT/test_review_draft_blind.py`                         | S222                                                                   |    1 |
| 後端 integration | 4.4      | `IT/test_review_isolation.py`                           | S313＊（另有 03-02-S254，不計數）                                      |    1 |
| 前端             | 5.4      | `RV/review-status-track.test.tsx`                       | S227、S228、S229                                                       |    3 |
| 前端             | 6.1      | `RV/decision-row.test.tsx`                              | S208、S209、S210、S211、S420                                           |    5 |
| 前端             | 6.2      | `RV/review-card.test.tsx`                               | S200、S201、S203、S214、S215、S217、S235、S308、S309、S311、S351、S419 |   12 |
| 前端             | 6.3      | `RV/review-unit.test.tsx`                               | S206＊、S223、S224、S226、S230、S231、S232、S236＊、S332＊             |    9 |
| 前端             | 6.4      | `RV/unit-column.test.tsx`                               | S237、S238、S239、S241                                                 |    4 |
| 前端             | 6.4      | `AW/sample-column.test.tsx`                             | S242                                                                   |    1 |
| 前端頁面         | 7.3      | `APP/annotation-workspace-page.review.test.tsx`         | S12、S14、S15、S31、S45、S168、S204、S205、S331、S337、S387、07-01-S51 |   12 |
| 前端頁面         | 7.4      | `APP/annotation-workspace-page.review-guides.test.tsx`  | S381                                                                   |    1 |
| 前端頁面         | 7.5      | `APP/annotation-workspace-page.review-unsaved.test.tsx` | S416、S417                                                             |    2 |
| E2E              | 9.2      | `e2e/annotation/annotation-review-unit.spec.ts`         | S19、S25、S26、S240、S379、S386、07-01-S03、07-01-S104                 |    8 |
| E2E              | 9.1、9.3 | `e2e/annotation/annotation-review-draft.spec.ts`        | S220、S418                                                             |    2 |
| E2E              | 9.4      | `e2e/annotation/annotation-review-layout.spec.ts`       | S202、S213                                                             |    2 |

S308、S309、S311、S419 的平台那一半（給哪些實體）在 3.6 以補充的測試驗。剩下的由誰驗：S206 定稿卡的內容、S332 看得到自己先前送出的內容 → #1229；S236 仲裁版面、S313 處置例外的專案負責人 → #1350；03-02-S254 的標記結果 → #1258。

## Workflow follow-up

- `acceptance-verifier` 覆蓋 75 條：71 條完整、4 條「部分驗證」，另加 03-02-S254。寫明爭議中與已定稿的單位是準備的資料、「查看差異」的 12 條以共用規則為證據；量測的數字與 `coverage` 的實測值貼進 `acceptance.md`。
- `ops` 更新 `scenario-ledger.json`：71 條結清；部分的 4 條指向上面的接手單；03-02-S254 改指向 #1258，不整筆結清。
- `ops` 在接手的 issue 加移交清單：
  - #1229：拒絕先以只讀決定再拿鎖；送出的是畫面那一份快照的 `answer.revision`、決策與修正內容，不是最後讀到的；S206、S332；S409 (2) 的通知已經有了；拿掉操作列過渡的兩句，給 `ActionRow` 按鈕；送出時以 `review_revision` 比對；`answer_diff.py` 與 `RV/answer-diff.ts` 直接用；給出走過哪一條路；送出後清掉草稿與那個單位沒存的內容
  - #1350：S236、S313 的 (3)；仲裁的版面；左欄的第 4 種「他的帳號裁定過的」補進 `TK/repository/reviewer_share.py` 那一個條件（維護者 2026-12-28 裁定），只能看；爭議中的單位多了之後照 4.7 的數字決定要不要部分索引
  - #776：清單的列用 `TK/repository/reviewer_share.py`；「先送出自己的標記」那一句移到資訊卡與清單之間
- issue #1228 的實作事項都有落點：草稿不寫歷程（4.3）、歷程的接點（#1327 已接，4.3 證明）、決策的字（5.6）、受審答案的版本（2.1、3.6）、升版前已送出的作答（#1327 的 migration 已處理，沒有人接手的單位落在未指派）、對話串（3.6、6.2、9.3）。
- `ops` 更新 `docs/specs/` 的 03、04、07 模組索引裡 03-02、04-02、07-01 的實作進度。
- PR 本文列出 ui 的例外表與補寫的文字、clarification 的決議與 2026-12-28 的預設做法。
