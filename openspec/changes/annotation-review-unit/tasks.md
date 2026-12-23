# Tasks

依據：行為看 `specs/`，做法看 [design.md](./design.md)（下稱 D）與 [system-design.md](./system-design.md)（下稱 sd），欄位看 [api-contract.md](./api-contract.md)（下稱 ac），畫面看 [ui-design.md](./ui-design.md)（下稱 ui），裁定看 [clarification.md](./clarification.md)（Qn、Pn）。

## 怎麼分工

| 線   | 群組    | 只改這些                                                                                                                                    | 什麼時候開始                                                |
| :--- | :------ | :------------------------------------------------------------------------------------------------------------------------------------------ | :---------------------------------------------------------- |
|      | 1       | 核對；只留 1.2 的 `frontend-routes.mdx`                                                                                                     | #1327、#1317 與 #1340 都合併之後（#778、#1279、#1280 更早） |
| 後端 | 2、3、4 | `backend/`、`docs/diagrams/`（`frontend-routes.mdx` 除外）、`scripts/`、`critical-coverage.json` 的後端清單、`frontend/src/api/generated/`  | 群組 1 之後，依序                                           |
| 前端 | 5       | `frontend/src/`（`api/generated/` 除外）、`design/system/`（原型與 token 除外）                                                             | 群組 1 之後，依序；5.1 另外等 2.1 的案例檔                  |
|      | 6       | 關卡，不改功能                                                                                                                              | 2 到 5 都完成之後                                           |
| 前端 | 7、8、9 | `frontend/src/`、`e2e/`、`frontend-routes.mdx`、`critical-coverage.json` 的前端清單、本 change 的 `style-map.json` 與 `ui-design.md` 的數值 | 關卡 6.1 通過之後，依序                                     |
|      | 10      | 不改功能，只檢查                                                                                                                            | 全部完成後                                                  |

一個 worktree，同時最多一位後端與一位前端。**可以同時做的只有群組 2 到 4（後端）和群組 5（前端）。** 其他都依序。各自以路徑 `git add`，不同時提交。每個 task 的檢查通過就提交一次。

共同約定：

- **路徑**：`TK/` 是 `backend/app/modules/task/`，`BT/` 是 `backend/tests/`，`IT/` 是 `backend/tests/integration/task/`，`AW/` 是 `frontend/src/features/annotation/annotation-workspace/`，`RV/` 是 `AW/review/`，`AL/` 是 `frontend/src/features/annotation/annotation-list/`，`AC/` 是 `frontend/src/components/answer-controls/`，`PG/` 是 `frontend/src/pages/annotation-annotation-workspace/`，`APP/` 是 `frontend/src/app/`。語言檔在 `frontend/src/lib/i18n/locales/{zh-TW,en}/`，字面照 ui §字面
- **前面五張單的檔案**現在還不在 `main`，名稱取自它們的規劃；群組 1 核對後，不同的先改這份文件
- **TDD**：先寫失敗的測試，確認紅燈是因為行為還沒做，再實作。同一個 task 交付測試與實作
- **編號**：寫在測試標題的開頭（`[04-02-S<n>]`），一個編號只由一個 task 的一則測試主責，見最後的對照表。前面的單標過、這次才驗到剩下一半的（S45、S168、S313、07-01-S104），在主責的 task 把標記移過來，原來的測試留著、只拿掉編號。補充的測試只寫 Scenario 名稱
- **兩輪**：同一組後端測試跑 `cd backend && uv run pytest <檔案>` 與 `cd backend && TEST_DATABASE_URL=postgresql+asyncpg://... uv run pytest <檔案>`（本機 `docker run postgres:16`），PostgreSQL 那一輪 0 skipped
- **後端檢查**：`cd backend && uv run ruff check . && uv run ruff format --check . && uv run mypy --strict app tests/support && uv run lint-imports && uv run pytest -m lint -p no:xdist tests/lint && uv run pytest tests/unit/test_size_limits.py`
- **前端檢查**：`pnpm --filter frontend lint && pnpm --filter frontend typecheck && pnpm --filter frontend build`
- **跑指定的前端測試**：`cd frontend && pnpm exec vitest run <檔案>`。`pnpm --filter frontend test -- <檔案>` 會忽略檔名、跑完全部
- **標記員沒有變**：前端改到共用檔案的 task 都另跑 `cd frontend && pnpm exec vitest run src/features/annotation src/components/answer-controls`，既有的斷言一條都不改
- **E2E 用自己的埠**：`E2E_BASE_URL=http://localhost:5283 E2E_API_URL=http://localhost:8283 pnpm --filter e2e exec playwright test <檔案>`，先確認沒有人用。寄信的替身固定在 4319，別的 worktree 正在跑 E2E 時等它結束
- **契約零差異**：`pnpm api:sync` 之後 `git status --porcelain -- backend/openapi.json docs/diagrams/architecture/api.openapi.json frontend/src/api/generated` 沒有輸出
- **前端先停**：3.8、4.5、4.8 的檢查會讀 `frontend/src/` 還沒提交的檔案。跑之前主 session 先讓前端停在已提交、檢查通過的狀態（`git status --short frontend/src` 除了產生的檔案沒有輸出），跑完才繼續
- 本機只跑 task 列出的檔案，全部的測試由 PR 的 CI 證明（10.2）。提交後分支上沒有紅的測試
- 假資料要一眼看得出是假的，記號用 `CANARY-` 開頭。不在 worktree 建置文件站，文件只跑 `pnpm check:specs`

## 1. 認領時核對

- [ ] 1.1 併入 `origin/main`，逐項核對並把「相同／不同／沒有」寫進 issue #1228。**規格（含 #1340）**：下面 75 列與 Q91 到 Q93 對 `specs/` 與 ui §字面 的每一句，兩種語言。`specs/` 已對過 #1340 的 `2afafc737`（S202、S204、S211、S213、S240），合併時的字面不同就先改 `specs/` 與主責的測試再開工。**#1327**：`TK/repository/review_units.py` 的 `review_units`、`unit_state`，`TK/service/review_facts.py` 的 `find_unit`、`lock_unit`（寫回同一個值的寫入）、`reviewed_by`，`TK/repository/review_drafts.py` 與草稿的外鍵指向單位、沒有整份答案的版本，`BT/support/review_units.py`、`BT/lint/test_review_draft_access.py`。**#1317**：`TK/answer_revision.py`、`current_record`、讀回作答的形狀、`BT/contracts/answer_check_cases.json` 的寫法、`e2e/shared/task_db.py`。**#778**：`TK/workspace_settings.py` 的 `workspace_outputs`、`TK/service/item_texts.py` 的 `answering`、`version_column_facts`、`BT/lint/test_answering_no_type_names.py`。**#1279**：`WORKSPACE_GRANT`、`find_granted_task`、`frozen_settings`、`summarise`、`SUMMARY_MAX_LENGTH`、`AnnotationWorkspaceRepository`、擋讀作答的靜態檢查。**#1280**：`TK/service/annotation_guideline.py` 與 `TK/service/guideline_files.py`。**#774**：`TK/answer_values.py` 的五種形狀與找重複的那一段。**#773**：`require_acting_permission`、`ItemTextReader.labels`、`BT/support/leak_scan.py` 的 `MAY_SELECT`、`scripts/measure-annotation-reads.mjs`。另把 D12 表裡的條文和歸檔後的主規格逐條比，底本變了就回報。有不同就停下回報，不自己轉接。驗證：核對表在 #1228；`pnpm check:specs`、`pnpm check:er`、`pnpm exec openspec validate annotation-review-unit --strict` 通過，而且沒有「Archive would refuse」 [@backend-developer]
- [ ] 1.2 核對前端，補進同一則：**#1279** 的 `AW/annotation-workspace-view.tsx`、`workspace-breadcrumb.tsx`、`sample-column.tsx`、`sample-navigation.tsx`、`question-card.tsx`、`use-annotation-workspace.ts`、`annotation-workspace-cache.ts`、`use-sample-shortcuts.ts`、`PG/`；**#1280** 的 `guideline-column.tsx`、`guideline-drawer.tsx`；**#778** 的 `AW/answering/` 與 `AC/`；**#1317** 的 `AW/submission/action-row.tsx`、`unsaved-dialog.tsx`、`unsaved-answers.ts`、`PG/use-workspace-unsaved.ts`；**#773** 的 `frontend/src/lib/annotation-address.ts` 的 `ListNotice`、`AL/annotation-list-card.tsx`、`annotation-list-view.tsx`。接著照 ui §常駐文件異動 先改 `docs/diagrams/architecture/frontend-routes.mdx`，標為規劃；跑 `node scripts/compare-prototype-impl.mjs openspec/changes/annotation-review-unit/style-map.json --prototype-only`。不同就停下回報。驗證：結束碼 0；`pnpm check:specs` [@frontend-developer]

## 2. 後端：不讀資料庫的規則

- [ ] 2.1 差異比對：先寫案例檔 `BT/contracts/answer_diff_cases.json`（一例給形狀、兩份作答、各段或各則文字，期望差異項與它的文字；含每一種作答形狀、項目對、對話串、沒有位置、😀、只換順序、兩邊無法判定），再寫失敗的 `BT/unit/task/test_answer_diff.py`：`[04-02-S218]`、`[04-02-S219]`、`[04-02-S294]`、`[04-02-S295]`、`[04-02-S296]`、`[04-02-S305]`、`[04-02-S333]`、`[04-02-S334]`、`[04-02-S335]`、`[04-02-S336]`、`[04-02-S352]`、`[04-02-S353]`、「只換順序是相同」「無法判定的比法」「虛構的輸出類型照樣比」、案例檔少一種形狀時失敗；指紋和順序無關、改了無法判定的理由會變。先把 `TK/answer_values.py` 找重複的那一段抽成同一個檔案的 `merge_keys`，再做 `TK/answer_diff.py`，從那裡引用；`answer_values.py` 不得 import `answer_diff.py`。驗證：該檔與 #774 的 `BT/unit/task/test_answer_values.py`（斷言不改）；「後端檢查」（D5、D10） [@backend-developer]
- [ ] 2.2 六個分支與草稿的內容：`TK/review_branch.py`、`TK/decision_payload.py`。先寫失敗的 `BT/unit/task/test_review_branch.py`：「判斷的順序」走遍每一種組合、重新加入的人落在未指派、可以審而狀態不是待審時丟錯；`BT/unit/task/test_decision_payload.py`：只還原指紋相符的、個數、取消的不在裡面、看不懂的舊內容不還原也不報錯。驗證：兩個檔與「後端檢查」（D4、D6；等 2.1） [@backend-developer]
- [ ] 2.3 可以選的實體：`TK/review_entities.py`。先寫失敗的 `BT/unit/task/test_review_entities.py`：三處合起來去重、兩段各找一次、已被占用的略過、找不到就沒有位置、宣告的起訖取完就丟、其他形狀略過、受審的三元組不變。驗證：該檔與「後端檢查」（sd §純關係任務的實體；等 2.2） [@backend-developer]
- [ ] 2.4 重新產生 `openapi.json` 與前端型別並確認與 `api-contract.md` 一致：這一組不改契約。`critical-coverage.json` 的 `answer-isolation` 加 `TK/answer_diff.py`、`TK/review_branch.py`、`TK/review_entities.py`、`TK/decision_payload.py`。驗證：契約零差異；`node --test scripts/tests/check-critical-coverage.test.mjs`（等 2.3） [@backend-developer]

## 3. 後端：五個端點

- [ ] 3.1 契約與授權：`TK/schemas/review_workspace.py`、`TK/router/review_workspace.py`、`TK/router/common.py` 的 `REVIEW_GRANT`、三個 `409` 的錯誤碼，service 先丟 `NotImplementedError`。先寫失敗的 `IT/test_review_authorization.py`：「每一種進不來的人」與 `422` 的形狀；`BT/unit/task/test_review_schemas.py` 鎖住五個回應的欄位、可不可以是空值，並確認標記員的三個回應沒有多欄位。**同一次**把五個 `operationId` 登記進 `BT/support/leak_calls.py`；`BT/support/leak_scan.py` 的 `MAY_SELECT` 只替 `getReviewWorkspace`、`listReviewWorkspaceUnits` 放行可公開清單，先在 `BT/unit/test_leak_scan_rules.py` 寫失敗的反例（另外三個取可公開清單、這兩個取分類清單的其他部分）。掃描之前先跑 `pnpm api:sync`，產生的契約與型別一起提交。驗證：以上兩輪；`BT/integration/test_dataset_leak_scan.py` 兩輪；`cd backend && uv run pytest tests/unit/test_openapi.py tests/unit/test_openapi_components.py tests/unit/test_openapi_tags.py`；「後端檢查」（D1、D7） [@backend-developer]
- [ ] 3.2 他那一份與他自己的事實：`TK/repository/reviewer_share.py`、`TK/service/review_viewer.py`、`TK/service/member_directory.py` 的 `annotator_names`、`backend/app/modules/account/service/member_accounts.py` 的 `code`。先寫失敗的 `IT/test_review_viewer.py`：在不在名冊、是不是仲裁者、帳號審過、重新加入的人、自己還沒送出的那幾筆（沒動過、只存草稿、已送出、被排除、別的回合）；`IT/test_review_annotator_names.py`：「四種標記員」的資料面、使用中的短碼每次相同、和刪除之後的不同。驗證：兩輪；帳號模組既有的測試不改；「後端檢查」（Q3；等 3.1） [@backend-developer]
- [ ] 3.3 外框：`TK/service/review_workspace.py` 的 `open`、`TK/repository/annotation_workspace.py` 的 `both_guidelines`。先寫失敗的 `IT/test_review_workspace_open.py`：「網址的每一種」「一個單位都沒有」、每一個都要先送出自己的、「有一筆的 id 不能用」（沒有 `id` 的那一筆不在這一回合的清單裡）、兩組說明、筆數與已送出。每一種都斷言先送出自己的在找標記員之前。驗證：兩輪；「後端檢查」（D2；等 3.2） [@backend-developer]
- [ ] 3.4 左欄：`ReviewWorkspaceService.units`。先寫失敗的 `IT/test_review_workspace_units.py`：分組跨頁、每一組的人數不隨頁變、停用的列照列而且沒有答案、有仲裁資格的爭議單位在內、筆數等於外框的、分頁的邊界、查詢次數固定。驗證：兩輪；「後端檢查」（等 3.3） [@backend-developer]
- [ ] 3.5 一個單位：`ReviewWorkspaceService.unit`、`TK/service/item_texts.py` 的 `declared_values`。先寫失敗的 `IT/test_review_workspace_unit.py`：「每一種畫面拿得到的」「標記員還沒送出的內容不給」「讀到一半有人動作」；`IT/test_review_entities_sources.py`，都經真的匯入與路由：「三處合起來給一份實體」（四種）「宣告的實體在兩段都找到」「宣告的實體兩段都找不到」「宣告的實體只在一段找到」「有實體辨識時不讀宣告的欄位」（監聽送往資料庫的參數）。驗證：兩輪；「後端檢查」（D6、D10；等 3.4） [@backend-developer]
- [ ] 3.6 存草稿：`TK/service/review_drafts.py`、`TK/repository/review_drafts.py` 的 `find`、`save`，步驟照 sd §存一次，鎖住單位是交易的第一句、它的結果到先送出自己的之後才看。先寫失敗的 `IT/test_review_drafts.py`：存、改理由、「取消也存得下來」「每一種不能存的單位」「重送同一份不算衝突」「換人又換回來後舊的記號無效」、只有改過的那一種不還原而且個數是 1、500 與 501 個字、內容相同不多寫。驗證：兩輪；`BT/lint/test_review_draft_access.py`；「後端檢查」（D3、D4；等 3.5） [@backend-developer]
- [ ] 3.7 說明檔案：`TK/service/annotation_guideline.py` 收組別，標記員那一側由端點固定。先寫失敗的 `IT/test_review_guideline_files.py`：「兩組檔案各讀一次」「審核員讀檔案的規則相同」、儲存故障、斷線後檔案有關。驗證：該檔與 #1280 的 `IT/test_annotation_guideline_files.py`、`test_annotation_guideline_isolation.py`（斷言不改）兩輪；`grep -rn NotImplementedError backend/app/modules/task` 沒有本單留下的（等 3.6） [@backend-developer]
- [ ] 3.8 重新產生 `openapi.json` 與前端型別並確認與 `api-contract.md` 一致，逐欄核對五個操作與三個錯誤碼。`critical-coverage.json` 的 `answer-isolation` 加 `TK/service/review_workspace.py`、`review_viewer.py`、`review_drafts.py`、`TK/repository/reviewer_share.py`。驗證：契約零差異；`BT/integration/test_exported_document.py` 兩輪；`pnpm --filter frontend typecheck`（前端先停）；「後端檢查」（等 3.7） [@backend-developer]

## 4. 後端：證明、量測與文件

- [ ] 4.1 先送出自己的，三處都一樣：先寫失敗的 `IT/test_review_own_item_first.py`：「三個操作說的都一樣」（五種單位乘三個操作，逐字相同、沒有寫入，紀錄檔沒有內容）、「送出之後照常」。另故意把檢查移到看單位之後，確認會紅，不提交。驗證：兩輪；「後端檢查」（D2） [@backend-developer]
- [ ] 4.2 同時發生，兩種資料庫都用兩條真的連線（SQLite 用磁碟上的檔案）：先寫 `IT/test_review_draft_race.py`：「兩條連線同時存」（第一次存、都帶舊記號）、換人與存草稿的兩種先後、標記員送出不等存草稿、第一份草稿與送出審核（用 #1327 的替身）。每一對兩種先後都跑，用另一條連線拿著鎖控制先後，不用睡；每一則有時限。驗證：兩輪各連跑 10 次；把 `lock_unit` 換成只讀的鎖時 SQLite 會紅、拿掉記號的比對時會紅，都試過、不提交，寫在 PR（D3；等 4.1） [@backend-developer]
- [ ] 4.3 別人看不出來：先寫失敗的 `IT/test_review_draft_blind.py`：`[04-02-S222]`，存之前與存之後，另一位審核員、仲裁者、專案負責人、標記員各讀工作區、清單、歷程與成員管理，逐字相同；`last_activity_at` 不變；歷程、稽核都沒有新列。驗證：兩輪（sd V8；等 4.2） [@backend-developer]
- [ ] 4.4 答案隔離：先寫失敗的 `IT/test_review_isolation.py`：`[04-02-S313]`（從 #1279 的測試移過來；兩份只差受保護部分的資料集，五個操作、每一個單位、每一種拒絕、兩種語言逐字比對，**比對前不得排序**；兼任專案負責人再一次）、「比對真的抓得到差異」（兩個常駐的反例，不改產品的程式）、「兼任的人看到的相同」；`BT/integration/test_dataset_leak_scan.py` 讓受派的審核員走到五個操作。擴充 #1279、#1317 擋讀作答的靜態檢查：「審核讀受審的答案只有一處」。驗證：兩輪；「後端檢查」（D7、D10；等 4.3） [@backend-developer]
- [ ] 4.5 不看輸出類型的名稱：先寫失敗的 `IT/test_review_new_output_type.py`（清單多一種虛構的，外框、單位、存草稿與差異都有它）；`BT/lint/test_answering_no_type_names.py` 的名單加本單的後端檔案與 `RV/`，資料夾還不存在時照 #778 的做法。驗證：前者兩輪；「後端檢查」（前端先停）（D10；等 4.4） [@backend-developer]
- [ ] 4.6 **量大量單位**（D9）。先寫失敗的 `IT/test_review_volume.py`：查詢次數固定、兩種資料庫的查詢計畫都沒有掃整張審核單位的表；`scripts/measure-annotation-reads.mjs` 與 `BT/support/annotation_volume.py` 加「二十萬個單位、一人兩萬個」，先在 `scripts/tests/measure-annotation-reads.test.mjs` 寫失敗的判斷。後端限 1 GB、2 顆 CPU，**主機閒置時**才量（先記平均負載，高於核心數的一半就不量），兩種資料庫各三次、取最高：外框、左欄第一頁與最後一頁、一個單位。驗證：該檔兩輪；`node --test scripts/tests/measure-annotation-reads.test.mjs`；「二十萬個單位都在上限內」結束碼 0，數字寫進 PR、sd §花多少，留給 `acceptance.md`。**任何一次超過 PostgreSQL 5 秒或 SQLite 10 秒就停下回報，不進關卡**（等 4.5） [@backend-developer]
- [ ] 4.7 依實作校正 `docs/diagrams/architecture/data-table-dictionary.mdx`：`annotation_review_draft.decision_payload` 的結構拿掉「規劃」。沒有表、欄或 migration，`uv run alembic heads` 不變。驗證：`pnpm check:er && pnpm check:specs`（等 3.6） [@dba]
- [ ] 4.8 依實作校正 `docs/diagrams/architecture/` 的 `backend-modules.mdx`、`error-codes.mdx`、`endpoint-authorization.mdx`，拿掉本單的「規劃中」。重新產生 `openapi.json` 與前端型別並確認與 `api-contract.md` 一致。驗證：`pnpm check:specs`；契約零差異；「後端檢查」（前端先停）（等 4.6、4.7） [@backend-developer]

## 5. 前端：不讀 API 的規則與零件（可和群組 2 到 4 同時）

- [ ] 5.1 差異比對：`RV/answer-diff.ts`。先寫失敗的 `RV/answer-diff.test.ts`，讀 `backend/tests/contracts/answer_diff_cases.json` 跑全部案例（「兩邊跑同一份案例」），少跑一種形狀就失敗。驗證：該檔與「前端檢查」；暫時改掉一邊的規則確認會紅，不提交（D5；等 2.1） [@frontend-developer]
- [ ] 5.2 決策的規則與沒存的內容：`RV/review-decisions.ts`、`RV/unsaved-reviews.ts`，都還沒接進頁面。先寫失敗的同名測試：「三種決策各改一次答案」「快捷鍵一次決定全部」的結果、一個單位一份、任務與階段分開、答案改過之後那一種的修正內容不再用、關頁籤要列哪幾個單位（左欄的順序、最多 5 個）、只有存好的決策時不必問、內容沒有出現在主控台。驗證：該兩檔與「前端檢查」（D8；等 5.1） [@frontend-developer]
- [ ] 5.3 狀態軌與流程抽屜：`RV/review-status-track.tsx`、`RV/review-flow-sheet.tsx`；`design/system/components/review-status-track.md` 的實作路徑與 `design/system/MASTER.md`、`screen-inventory.md` 的對照。先寫失敗的 `RV/review-status-track.test.tsx`：`[04-02-S227]`、`[04-02-S228]`、`[04-02-S229]`、「還不知道走過哪一條路」、三種路線；`RV/review-flow-sheet.test.tsx`：焦點進出、`Esc`。驗證：該兩檔；`node scripts/check-component-reuse.mjs`；「前端檢查」（等 5.2） [@frontend-developer]
- [ ] 5.4 原答案的文字：`RV/answer-text.tsx`。先寫失敗的同名測試：五種形狀、項目對、無法判定的理由有與沒有、很長的在框裡捲、帶記號的內容只當文字。驗證：該檔與「前端檢查」（等 5.3） [@frontend-developer]
- [ ] 5.5 清單上的那一句（Q5）：`frontend/src/lib/annotation-address.ts` 的 `notice` 多認 `own_annotation_first`，`AL/annotation-list-card.tsx`、`annotation-list-view.tsx`，`common` 語言檔。先寫失敗的測試：`annotation-address.test.ts`、`AL/annotation-list-card.test.tsx`：「說明記在網址上而且只給審核員」「換條件就不再說明」、朗讀一次；原本「沒有可處理」的測試不改。驗證：`cd frontend && pnpm exec vitest run src/lib src/features/annotation/annotation-list src/app/annotation-list-page.entry.test.tsx`；「前端檢查」（等 5.4） [@frontend-developer]

## 6. 關卡：第一次審查

- [ ] 6.1 併入最新的 `origin/main`，跑「後端檢查」「前端檢查」、契約零差異、`pnpm test:scripts`、`pnpm check:specs`、`pnpm check:er`，推上草稿 PR，CI 全部 `success`，`coverage` job 的 `answer-isolation` 前後端都不低於 90%；再由主 session 以 `codex exec` 審查群組 1 到 5 的差異與產生的 client，特別看：先送出自己的三處有沒有先看到單位、別人看不看得出他有動作、兩個視窗與換人、外洩掃描的兩個放行、宣告欄位什麼時候會讀、兩份差異比對。Critical 與 High 由寫那段程式的角色修好、重審。驗證：PR 上有審查留言，沒有未解決的 Critical 或 High；**通過之前不開始群組 7**（D11） [@backend-developer]

## 7. 前端：接起來的頁面（依序）

每個 task 都跑「標記員沒有變」與「前端檢查」。

- [ ] 7.1 讀取與字：`RV/use-review-workspace.ts` 把四個讀取折成畫面狀態，`AW/annotation-workspace-cache.ts` 一起清審核的快取，語言檔 `annotationWorkspace` 全部的鍵。先寫失敗的 `RV/use-review-workspace.test.tsx`：照 ac 的錯誤表逐列、「連續換單位只畫最後一個」、失去角色與先送出自己的之後快取裡什麼都沒有、重讀不蓋掉決策與修正內容、重讀只有一次。加進 `critical-coverage.json` 的 `answer-isolation` 前端清單，`RV/unsaved-reviews.ts` 也加。驗證：`cd frontend && pnpm exec vitest run src/features/annotation src/lib/i18n`；`node --test scripts/tests/check-critical-coverage.test.mjs`（D1） [@frontend-developer]
- [ ] 7.2 左欄：`RV/unit-group.tsx`，`AW/sample-column.tsx` 收列的內容。先寫失敗的 `RV/unit-group.test.tsx`：`[04-02-S237]`、`[04-02-S238]`、`[04-02-S239]`、`[04-02-S241]`、同名與已刪除的寫法、「一組被切在兩頁」「只用鍵盤走左欄」；`AW/sample-column.test.tsx`：`[04-02-S242]`。驗證：該兩檔（等 7.1） [@frontend-developer]
- [ ] 7.3 決策列與理由：`RV/decision-row.tsx`。先寫失敗的 `RV/decision-row.test.tsx`：`[04-02-S208]`、`[04-02-S209]`、`[04-02-S210]`、`[04-02-S211]`（五種、兩種語言，試標的那一行和理由欄同一次出現；(5) 先以傳入的狀態驗，7.4 接上控制項後再驗一次）、合成一張時兩個理由欄各接在自己那一組後面、`[04-02-S420]`（打字、貼上、輸入法）、選了沒有讀螢幕讀得出來。驗證：該檔（Q1；等 7.2） [@frontend-developer]
- [ ] 7.4 審核卡：`RV/review-card.tsx`，`AW/answering/use-item-answer.ts`、`output-controls.tsx` 收受審的答案當起始值，審核員勾「無法判定」沒有理由欄；**修正區可以選的實體用平台給的 `entities`**，不從受審的三元組或題目推。先寫失敗的 `RV/review-card.test.tsx`：`[04-02-S200]`、`[04-02-S201]`、`[04-02-S203]`（兩種）、`[04-02-S214]`、`[04-02-S215]`、`[04-02-S217]`、`[04-02-S235]`、`[04-02-S351]`、`[04-02-S419]`（清單有平台給的四個，沒有被三元組用到的也選得成主體；另一份給三個時就是三個）、`[04-02-S308]`（兩段各高亮一個）、`[04-02-S309]`（列在清單、不高亮）、`[04-02-S311]`、「無法判定的理由」「三種決策各改一次答案」「審核員勾無法判定沒有理由欄」。驗證：該檔與 `BT/lint/test_answering_no_type_names.py`（掃到 `RV/`）；暫時不讀 `entities` 時 S308、S309、S311、S419 都要紅，不提交（D8、D10；等 7.3） [@frontend-developer]
- [ ] 7.5 橫幅與六種畫面：`RV/unit-context.tsx`、`RV/review-unit.tsx`，只看平台給的分支。先寫失敗的 `RV/review-unit.test.tsx`：`[04-02-S223]`、`[04-02-S224]`、`[04-02-S226]`、`[04-02-S230]`、`[04-02-S231]`、`[04-02-S232]`、`[04-02-S206]`、`[04-02-S236]`、`[04-02-S332]`（兩種）、「還沒送出時橫幅只有兩項」、題目卡什麼時候留著。驗證：該檔（D6；等 7.4） [@frontend-developer]
- [ ] 7.6 存草稿：`RV/use-decision-draft.ts`。先寫失敗的同名測試（假的時鐘）：打字停下才存、離開欄位與換單位馬上存、一個單位一次一個請求、5、15、30、60 秒再試、網路恢復馬上試、「不確定有沒有存入時不會誤判」、別的視窗較新之後不再試、被拒絕時重讀並丟掉、「只有改過的那一種要重新做」的通知只說一次、「重新整理後修正過的那幾種要重來」。驗證：該檔（D4；等 7.5） [@frontend-developer]
- [ ] 7.7 頁面接起來：`AW/annotation-workspace-view.tsx`、`workspace-breadcrumb.tsx`、`sample-navigation.tsx`、`use-sample-shortcuts.ts`、`guideline-column.tsx`、`guideline-drawer.tsx`、`AW/submission/action-row.tsx`、`PG/annotation-workspace-page.tsx`、`frontend/src/app/router.tsx` 的快捷鍵組。先寫失敗的 `APP/annotation-workspace-page.review.test.tsx`：`[04-02-S204]`、`[04-02-S205]`、`[04-02-S331]`、`[04-02-S337]`（兩種，沒有存草稿的請求）、`[04-02-S12]`、`[04-02-S14]`、`[04-02-S15]`、`[04-02-S45]`、`[04-02-S381]`、`[04-02-S387]`、`[04-02-S31]`、`[04-02-S168]`、`[07-01-S51]`、「不該觸發的時候」「審核員回到自己的清單」「換審核單位時兩個值一起換」「審核員在標記工作區的瀏覽器標題」「開著的時候不自己換」「沒存下來時不說會自動存」。驗證：`cd frontend && pnpm exec vitest run src/app/annotation-workspace-page.review.test.tsx src/app/router.test.tsx src/app/app-shell-layout.sidebar-roles.test.tsx src/features/app-shell`（等 7.6） [@frontend-developer]
- [ ] 7.8 關頁籤：`PG/use-workspace-unsaved.ts`、`AW/submission/unsaved-dialog.tsx` 收標題與內文、`frontend/src/app/app-root.tsx`。先寫失敗的 `APP/annotation-workspace-page.review-unsaved.test.tsx`：`[04-02-S416]`、`[04-02-S417]`（四種、(3) 兩種原因、兩種語言）、「關了不會不見的就不問」（含非作用中的頁籤與「全部關閉」）、「放棄變更只丟掉沒存的」、登入結束時清掉。驗證：該檔與 `src/app/app-root.tabs.test.tsx`、#1317 的關頁籤測試（斷言不改）（D8；等 7.7） [@frontend-developer]

## 8. E2E（依序）

- [ ] 8.1 準備資料：新增 `e2e/shared/annotation-review.ts`（以產品的操作建立任務、標記員真的送出、單位由 #1327 分派，含同一筆兩位同名與一位已刪除帳號的標記員；開啟單位、選決策、改答案的操作）；`e2e/shared/task_db.py` 只加「把一個單位改派給另一位審核員」與「把單位寫成爭議中或已定稿」，防護不變。驗證：每一種各做一次並以端點讀回；`pnpm --filter e2e test:static` [@frontend-developer]
- [ ] 8.2 新增 `e2e/annotation/annotation-review-unit.spec.ts`：`[04-02-S19]`、`[04-02-S25]`、`[04-02-S26]`、`[04-02-S240]`（五種、兩種語言；短碼由平台算，換一筆與重新整理後相同）、`[04-02-S379]`、`[04-02-S386]`（三種、兩種語言，另檢查收到的資料）、`[07-01-S03]`、`[07-01-S104]`（從 #1279 的測試移過來，(4) 審核員在工作區）；帶記號的受保護欄位不在畫面、網址與瀏覽器儲存。驗證：以自己的埠、`--repeat-each=3` 通過（等 8.1） [@frontend-developer]
- [ ] 8.3 新增 `e2e/annotation/annotation-review-draft.spec.ts`：`[04-02-S220]`、`[04-02-S418]`（真的斷線與兩個瀏覽器分頁；兩種語言）、開著的時候改派後按 `A`。驗證：同 8.2（等 8.2） [@frontend-developer]
- [ ] 8.4 新增 `e2e/annotation/annotation-review-layout.spec.ts`：`[04-02-S202]`（兩種標籤個數、三種寬度，逐顆量高與面積）、`[04-02-S213]`（三種寬度，中文與英文；量兩組與兩個理由欄的位置，每組三顆同一行而且一樣高，按鈕裡的字最多兩行、沒有被切掉）、「三種寬度都審得完」，1024 另驗一次。vitest 沒有版面，這兩條只在這裡證明。驗證：同 8.2；`e2e/annotation/` 全部以自己的埠通過，標記員的不改（等 8.3） [@frontend-developer]

## 9. 原型對照與第二次審查

- [ ] 9.1 校正 `style-map.json` 的前端 selector，啟動自己的前後端，跑 `node scripts/compare-prototype-impl.mjs openspec/changes/annotation-review-unit/style-map.json --frontend <網址>`，除了 ui 的例外表沒有其他差異；量不到的照 ui §版面與控制項對照 逐條看，1440 與 390、淺色與深色、中文與英文。依實作校正 `docs/diagrams/architecture/frontend-routes.mdx`，拿掉本單的「規劃」。驗證：結束碼 0，回報輸出；`pnpm check:specs` [@frontend-developer]
- [ ] 9.2 **第二次審查。** 本機檢查與 CI 同 6.1；主 session 以 `codex exec` 審查群組 7 到 9 的差異，特別看：換單位與改派時殘留什麼、草稿的再試、關頁籤問不問、標記員的畫面有沒有變、理由欄的說明有沒有和它同時出現。驗證：PR 上有審查留言，沒有未解決的 Critical 或 High（D11） [@frontend-developer]

## 10. 整體檢查

- [ ] 10.1 併入最新的 `origin/main`，照 D §和其他單的重疊 逐列對齊；D12 的條文和主規格逐條比，只差本單改的字。本機執行並回報摘要：「後端檢查」、契約零差異、「前端檢查」、`pnpm --filter e2e test:static`、`pnpm test:scripts`、`pnpm check:specs`、`pnpm check:er`、`pnpm check:scenarios --page 04-02,07-01`、`pnpm exec openspec validate annotation-review-unit --strict`；`git diff --name-only origin/main...HEAD` 沒有 `docs/specs/`、`design/prototype/`、`design/system/tokens/` [@backend-developer]
- [ ] 10.2 推上 PR 後，以 CI 證明本機沒有跑的全部測試並回報每個 job 的連結：`backend-sqlite`、`backend-postgres`（0 skipped）、`backend-redis`、`coverage`、`frontend` 與 E2E 的各段、`api-contract`、`compose`、`scenario-coverage`。驗證：全部 `success`；有偶發失敗要查出原因，不靠重跑過關 [@backend-developer]

## 75 條的主責測試

沒有寫規格編號的是 04-02；＊是只驗一部分的 7 條。

| 在哪裡驗         | task | 檔案                                                    | 編號                                                                         | 條數 |
| :--------------- | :--- | :------------------------------------------------------ | :--------------------------------------------------------------------------- | ---: |
| 後端 unit        | 2.1  | `BT/unit/task/test_answer_diff.py`                      | S218、S219、S294、S295、S296、S305、S333、S334、S335、S336＊、S352＊、S353＊ |   12 |
| 後端 integration | 4.3  | `IT/test_review_draft_blind.py`                         | S222                                                                         |    1 |
| 後端 integration | 4.4  | `IT/test_review_isolation.py`                           | S313＊                                                                       |    1 |
| 前端             | 5.3  | `RV/review-status-track.test.tsx`                       | S227、S228、S229                                                             |    3 |
| 前端             | 7.2  | `RV/unit-group.test.tsx`                                | S237、S238、S239、S241                                                       |    4 |
| 前端             | 7.2  | `AW/sample-column.test.tsx`                             | S242                                                                         |    1 |
| 前端             | 7.3  | `RV/decision-row.test.tsx`                              | S208、S209、S210、S211、S420                                                 |    5 |
| 前端             | 7.4  | `RV/review-card.test.tsx`                               | S200、S201、S203、S214、S215、S217、S235、S308、S309、S311、S351、S419       |   12 |
| 前端             | 7.5  | `RV/review-unit.test.tsx`                               | S206＊、S223、S224、S226、S230、S231、S232、S236＊、S332＊                   |    9 |
| 前端頁面         | 7.7  | `APP/annotation-workspace-page.review.test.tsx`         | S12、S14、S15、S31、S45、S168、S204、S205、S331、S337、S381、S387、07-01-S51 |   13 |
| 前端頁面         | 7.8  | `APP/annotation-workspace-page.review-unsaved.test.tsx` | S416、S417                                                                   |    2 |
| E2E              | 8.2  | `e2e/annotation/annotation-review-unit.spec.ts`         | S19、S25、S26、S240、S379、S386、07-01-S03、07-01-S104                       |    8 |
| E2E              | 8.3  | `e2e/annotation/annotation-review-draft.spec.ts`        | S220、S418                                                                   |    2 |
| E2E              | 8.4  | `e2e/annotation/annotation-review-layout.spec.ts`       | S202、S213                                                                   |    2 |

S308、S309、S311、S419 的平台那一半（給哪些實體）在 3.5 以補充的測試驗。剩下的由誰驗：S206 定稿卡的內容 → #1229；S236 仲裁版面 → #781；S313 處置例外的專案負責人 → #781；S332 看得到自己先前送出的內容 → #1229；S336、S352、S353 對話串的畫面 → #1318。

## Workflow follow-up

- `acceptance-verifier` 覆蓋 75 條：68 條完整、7 條「部分驗證」。寫明爭議中與已定稿的單位是準備的資料、「查看差異」的 12 條以共用規則為證據；量測的數字與 `coverage` 的實測值貼進 `acceptance.md`。
- `ops` 更新 `scenario-ledger.json`：68 條結清；部分的 7 條指向上面的接手單。
- `ops` 在接手的 issue 加移交清單：
  - #1229：S206、S332；S409 (2) 的通知已經有了；拿掉操作列過渡的兩句；`answer.revision` 送出時比對；`answer_diff.py` 與 `RV/answer-diff.ts` 直接用；給出走過哪一條路；送出後清掉草稿與那個單位沒存的內容
  - #781：S236、S313 的 (3)；仲裁與當事審核員的版面；左欄加上「他裁定過的」，改 `TK/repository/reviewer_share.py` 一處
  - #1318：S336、S352、S353 的畫面；審核員那一側的對話串由後做的那一張補
  - #776：清單的列用 `TK/repository/reviewer_share.py`；「先送出自己的標記」那一句移到資訊卡與清單之間
- 規格的兩處由下一張規格單補：使用中帳號的短碼（Q3）、空的單位沒有「審核決策說明」（Q4）。
- `ops` 更新 `docs/specs/` 的 04、07 模組索引裡 04-02、07-01 的實作進度。#1327、#1317、#778、#1279、#1280、#773 要先歸檔。
- PR 本文列出 ui 的例外表與補寫的文字、clarification 的決議。原型沒有的新東西，維護者 2026-12-23 已核可（Q8）。
