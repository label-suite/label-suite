# Tasks

依據：行為看 `specs/`，做法看 [design.md](./design.md)（下稱 D）與 [system-design.md](./system-design.md)（下稱 sd），欄位看 [api-contract.md](./api-contract.md)，畫面看 [ui-design.md](./ui-design.md)（下稱 ui），裁定看 [clarification.md](./clarification.md)。

## 怎麼分工

| 線   | 群組   | 只改這些                                                                                                                                                 | 什麼時候開始                    |
| :--- | :----- | :------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------ |
| 後端 | 1 到 6 | `backend/`、`docs/`（`frontend-routes.mdx` 除外）、`frontend/nginx.conf`、`frontend/src/api/generated/`、`scripts/`、`critical-coverage.json` 的後端清單 | 依序                            |
| 前端 | 7      | `frontend/src/`（`api/generated/` 除外）                                                                                                                 | 群組 3 提交之後，和 4 到 6 同時 |
| 前端 | 8、9   | 同上，加 `e2e/`、`frontend-routes.mdx`、本 change 的 `style-map.json`                                                                                    | 量測（6.1）通過之後             |
| 後端 | 10     | 同後端                                                                                                                                                   | 關卡 9.4 通過之後               |
| 前端 | 11     | 同前端                                                                                                                                                   | 關卡 9.4 通過之後，和 10 同時   |
| 前端 | 12、13 | 同 8、9                                                                                                                                                  | 量測（10.6）通過之後            |
|      | 14     | 不改功能，只檢查                                                                                                                                         | 全部完成後                      |

群組 1 到 9 是第一半（標記進度），不回傳作答；10 到 13 是第二半（標記結果與細項）。同一條分支、同一張 PR，每一半做完各送一次 Codex 審查（D10）。

兩條線在同一個 worktree：各自以路徑 `git add`，不同時提交。語言檔只由前端改；契約與生成的 client 只由後端的 task 重新產生。

共同約定：

- **路徑**：`TK/` 是 `backend/app/modules/task/`，`BT/` 是 `backend/tests/`，`IT/` 是 `backend/tests/integration/task/`，`TD/` 是 `frontend/src/features/task-management/task-detail/`，`LC/` 是 `frontend/src/components/list-controls/`（#1369）。語言檔是 `frontend/src/lib/i18n/locales/{zh-TW,en}/taskDetail.json`，字面照 ui §文案
- **TDD**：先寫失敗的測試，確認紅燈是因為行為還沒做，再實作。同一個 task 交付測試與實作
- **編號**：寫在測試標題的開頭（`[03-03-S<n>]`），一個編號只標在一則主責測試，見最後的對照表。補充的測試只寫 Scenario 名稱
- **兩輪**：同一組後端測試跑 `cd backend && uv run pytest <檔案>` 與 `cd backend && TEST_DATABASE_URL=postgresql+asyncpg://... uv run pytest <檔案>`（本機 `docker run postgres:16`），PostgreSQL 那一輪 0 skipped
- **後端檢查**：`cd backend && uv run ruff check . && uv run ruff format --check . && uv run mypy --strict app tests/support && uv run lint-imports && uv run pytest -m lint -p no:xdist tests/lint && uv run pytest tests/unit/test_size_limits.py`
- **前端檢查**：`pnpm --filter frontend lint && pnpm --filter frontend typecheck && pnpm --filter frontend build`
- **跑指定的前端測試**：`cd frontend && pnpm exec vitest run <檔案>`。`pnpm --filter frontend test -- <檔案>` 會忽略檔名、跑完全部
- **重新產生契約**：`pnpm api:sync`，再逐欄和 `api-contract.md` 核對
- **資料**：提交用真的儲存與送出（`BT/support/annotation_writes.py`、`e2e/shared/annotation-submission.ts`）。只有已結束的回合、審核的狀態、S226、S229、S230 與大量資料直接準備（sd §測試）
- **答案隔離**：每新增一個讀到作答或公開內容的檔案，同一個 task 就加進 `critical-coverage.json` 的「答案隔離」；`BT/lint/test_answer_isolation_paths.py` 會指出漏掉的
- 本機只跑 task 列出的檔案，全部的測試由 PR 的 CI 證明（14.2）。每個群組完成、檢查通過才提交；提交後分支上沒有紅的測試
- 假資料要一眼看得出是假的。不在 worktree 建置文件站，文件只跑 `pnpm check:specs`

## 1. 認領時核對

- [ ] 1.1 確認 #1327、#1338、#1369、#1370、#1414 都已合併而且歸檔，併入 `origin/main`。逐項核對並把每一項「相同／不同」寫進 issue，有不同就停下回報，不自己轉接：#1327 的 `unit_state` 在 `REVIEW_PROGRESS` 上、`BT/support/closing.py` 的 `assert_review_counts_hold`；#1338 的 `task_item_search_text`、`named_by_id`、`SearchTextWriter`、`app.scripts.fill_search_texts`，以及 `ItemTextReader` 還有沒有 `labels`（它的分支改成 `list_summaries`，取不到文字時給編號，本單要的是 `null`）；#1370 的 `ListSorting`、`sql_order`、`sample_id_key` 與 `sort` 的寫法 `<欄位>.asc`；#1369 的 `LC/` 與 `frontend/src/lib/list-sort.ts`；#1414 的 `TD/visible-tabs.ts` 的 `NOT_OPEN`、`isTabOpen`。再把 `component-gallery`、`task-members`、`iaa-calculation` 三份 delta 以合併後的主規格為底重寫，只留本單的改動，其他一字不少（D §合併的順序）。驗證：`cd backend && uv run alembic heads` 只有一個；`pnpm check:er && pnpm check:specs`；`pnpm exec openspec validate task-progress-results --strict` 通過，而且沒有「Archive would refuse」 [@backend-developer]

## 2. 資料表與最先要量的一件事

- [ ] 2.1 一個 revision，接在 1.1 確認的 head 後面：`TK/models/assignments.py` 加兩欄與兩個 CHECK，`TK/models/annotation_records.py` 加部分索引，`TK/models/item_search_texts.py` 加 `label_sort_key`、`label_exact_key`（PostgreSQL 標 `COLLATE "C"`）與兩欄同時為空或非空的 CHECK。先寫失敗的 `BT/integration/test_annotation_release_source_migration.py`：spec database-migration 的「有資料時升級再降級」「兩欄擋下不合法的值」「索引在兩種資料庫上建立與拿掉」，與排序值那兩欄的升降。跟著改釘住 head 的遷移測試與 `BT/integration/annotation_work_rows.py`。依實作校正 `docs/diagrams/architecture/data-table-dictionary.mdx` 與 `database-schema.er.json`：四欄與索引標已落地與 revision，欄數、外鍵與限制的條數照合併後的版本重新數。驗證：以上、`BT/integration/test_migrations.py`、`BT/unit/test_db_comments.py`、`BT/unit/test_check_constraints_match_migrations.py` 兩輪通過；`pnpm check:er && pnpm check:specs`（sd §資料模型異動） [@dba]
- [ ] 2.2 **最先量：標記結果的預設順序。** 新增 `TK/result_order.py`（標記結果兩個欄位與同分的順序）與 `TK/repository/annotation_results.py`，只做沒有篩選時的一頁：每筆樣本的完成時間、完成時間新到舊、沒完成的在後、**完整的同分順序**（sd §排序：階段、完成狀態、完成時間、樣本 ID、原字與摘要、識別碼）、總筆數；顯示列號時用 #1370 的 `sql_order`，顯示 `id` 時讀 2.1 的兩欄，量測的資料直接填好。先寫失敗的 `IT/test_annotation_results_order.py`：完成時間那一半的「標記結果的預設順序與換排序」、換頁不重複不漏掉、有排除與未指派時的完成時間。再擴充 `BT/support/annotation_volume.py`（200,000 筆各 1 個名額、200,000 筆各 3 個）與 `scripts/measure-annotation-reads.mjs`，先在 `scripts/tests/measure-annotation-reads.test.mjs` 以假的數字寫失敗的判斷。端點還沒有，這一次在限 1 GB、2 顆 CPU 的後端容器裡直接呼叫 repository，量第一頁與最後一頁。驗證：測試兩輪通過；主機閒置時兩種資料庫、兩種大小、列號與 `id` 兩種清單的數字貼進 issue。**任何一次超過 PostgreSQL 5 秒或 SQLite 10 秒，停下回報，不開始群組 3**（sd O9；D5；等 2.1） [@backend-developer]

## 3. 契約（完成後前端就能開始）

- [ ] 3.1 四個端點的契約：`TK/schemas/annotation_progress.py`、`TK/schemas/slot_actions.py`、`TK/router/annotation_progress.py`、`TK/router/slot_actions.py`，`TK/errors.py` 四個錯誤碼與 `backend/app/i18n/{zh-TW,en}/messages.json`；`sort` 照 #1370 列出八個值；service 的方法先丟 `NotImplementedError`。先寫失敗的 `IT/test_annotation_progress_authz.py`：spec annotation-answer-access「標記員什麼都拿不到」「沒有生效角色的人得到找不到」、annotation-reassignment「各種身分送出兩個動作」被拒絕的六種、annotation-progress「不能排序的欄位」，與 `422` 的形狀；並改 `BT/unit/task/test_task_settings_errors.py`。回應欄位的名稱用單元測試 `BT/unit/task/test_annotation_schemas.py` 鎖住，沒有 Email、理由、備註、作答時間與行序。驗證：以上兩輪通過；`cd backend && uv run pytest tests/unit/test_openapi.py tests/unit/test_openapi_components.py tests/unit/test_openapi_tags.py` 通過 [@backend-developer]
- [ ] 3.2 成員標記細項與標記結果的契約：`TK/schemas/annotation_results.py`（含 `answersWithheld` 與四個 `sort` 值）、`TK/router/annotation_results.py`，細項加進 `TK/router/annotation_progress.py`；service 先丟 `NotImplementedError`。3.1 的兩個測試檔加上這兩個端點，`annotatorId` 超過 100 個與 `sort=statistics.desc` 都是 `422`。驗證：同 3.1（等 3.1） [@backend-developer]
- [ ] 3.3 `IT/test_iaa_isolation.py` 的名單加上階段列的 `iaaStatus`，斷言它只在這兩個 schema；spec iaa-calculation「以標記員身分到不了計算狀態與結果」加上標記進度、「介面描述裡含 iaa 的名稱只有計算狀態與重試」。「重新產生契約」並確認與 `api-contract.md` 一致。驗證：該檔與 `BT/integration/test_exported_document.py` 兩輪、「後端檢查」、`pnpm --filter frontend typecheck` 通過；**提交後通知前端可以開始**（等 3.1、3.2） [@backend-developer]

## 4. 後端：進度的讀取

- [ ] 4.1 `TK/repository/run_progress.py` 的 `SlotCounts` 與 `TK/run_progress.py` 的 `RunProgress` 加必填的 `excluded`，出自**同一句**查詢；`ReviewCounts` 加必填的 `arbitration_items`，#1327 的實作回 0。`TK/repository/slot_states.py`（#773）不改。先寫失敗的 `IT/test_slot_states.py`：`[03-03-S229]`、`[03-03-S230]`（全部組合），並斷言作業數加 `excluded` 等於這個階段全部的名額、讀名額仍是一句。`IT/test_run_progress_reader.py`、`IT/test_round_completion.py`、`IT/test_closing_actions_race.py` 除了補必填的新欄位，斷言一條都不改。驗證：以上兩輪通過（D4） [@backend-developer]
- [ ] 4.2 退回時記下來源：`TK/repository/annotation_work.py`、`TK/service/annotation_work.py`。先改 `IT/test_annotator_work_release.py`：spec task-members「停用標記員保留已提交、退回未提交」（作業那一半）、「移除標記員的作業後果與停用相同」「退回兩次只留最後一次」，annotation-progress「先停用再移除的原因不變」，並驗是同一句 `UPDATE`。驗證：該檔與 `IT/test_annotator_work_release_race.py`、`IT/test_task_member_lapse.py` 兩輪通過 [@backend-developer]
- [ ] 4.3 新增 `TK/service/answer_access.py` 的 `AnswerViewer` 與 `open`（讀答案的部分在 10.3），與 `BT/lint/test_answer_reader_only.py`。先寫失敗的 lint 測試與反例（spec backend-code-boundaries「繞過出口的寫法都被擋下」），`BT/lint/test_annotation_list_readers.py` 加上這個出口（「標記員用的讀取碰不到這個出口」），與 `IT/test_answer_access_open.py`：「授權之後才失去角色」。驗證：該檔兩輪、`cd backend && uv run pytest -m lint -p no:xdist tests/lint` 通過（D1） [@backend-developer]
- [ ] 4.4 新增 `TK/service/stage_runs.py`、`TK/repository/annotation_progress.py` 的成員合計、`TK/service/annotation_progress.py`；`TK/result_order.py` 加成員進度的四個欄位，用 #1370 的 `ListSorting` 與它的分組；`submissionRate` 沿用 `TK/annotator_work_rules.py` 的 `completion_rate`。先寫失敗的 `BT/unit/task/test_result_order.py`：`[03-03-S245]`，四個給定的速度、兩個方向、全部沒有值；成員進度的同分（sd §排序：每一欄各一對只差那一欄的列、同名而每一欄都相同的兩列、加入時間對調後順序不變、已刪除的帳號），spec「成員進度同分只看畫面上的欄位」；`IT/test_annotation_progress.py`：`[03-03-S179]`（統計與可指派兩句）、`[03-03-S234]`、`[03-03-S399]` 的標記進度那一半、「沒選過階段時停在哪裡」「不存在的回合退回預設」「退回草稿後的新一輪不帶舊的數字」「回合鈕帶那一回合的結果」的欄位、「還沒開始的正式標記」「標記送出進度寫出未指派與已排除」「差一份時不寫 100%」「一筆都沒提交時沒有審核個數」「停用後有提交的人仍在表上」「帳號已刪除的人」「成員進度點表頭換排序」、最後送出時間是第一次送出的時間；每一種準備資料都核對各列相加等於合計，而且 `assignmentCount` 加 `excludedCount` 等於這個階段全部的名額；iaa-calculation「專案負責人與審核員看得到結果而看不到計算的細節」的標記進度那一半。`[03-03-S179]` 等 4.5、`[03-03-S399]` 等 10.4 補上另一半才標編號。驗證：兩輪通過，SQL 句數固定 [@backend-developer]
- [ ] 4.5 未指派清單：新增 `TK/service/annotation_slots.py` 的未指派；樣本編號用 1.1 核對過的共用方法，不另寫一份。先寫失敗的 `IT/test_unassigned_annotations.py`：「沒有記到來源的作業寫未知」「審核員看未指派清單」「id 不能顯示時用清單位置」「兩個檔案的分類不同」「有一筆的 id 沒有值」、一筆超長的編號、名單與不能派的人、分頁。驗證：該檔兩輪、「後端檢查」通過（等 4.3） [@backend-developer]
- [ ] 4.6 讀到一半有人動作與隔離：`IT/test_annotation_progress_snapshot.py`（「讀到一半有人動作時數字仍一致」，送出、排除、停用、發布各一次）與 `IT/test_annotation_progress_isolation.py`（帶記號的草稿、作廢的草稿、標準答案、受保護欄名，掃回應與 log；「有人開始審了」），沿用 `BT/support/leak_scan.py`。驗證：兩輪通過；`pnpm api:sync` 後契約零差異 [@backend-developer]

## 5. 後端：重新指派與排除

- [ ] 5.1 重新指派：`TK/repository/slot_writes.py`、`TK/service/slot_actions.py`，`TK/repository/annotation_work.py` 加 `abandon_live_record`，`backend/app/core/audit_registry.py` 加兩個動作。先寫失敗的 `IT/test_annotation_reassignment.py`：`[03-03-S225]`、「移除後又加回來的人」「重新指派成立」「留著已送出紀錄的作業」「重送重新指派」「階段已經結束」「編輯任務設定那一格被關掉」；並改 `BT/unit/test_audit_registry.py`。驗證：兩輪通過（sd §重新指派與排除） [@backend-developer]
- [ ] 5.2 排除：先寫失敗的 `IT/test_annotation_exclusion.py`：`[03-03-S226]`（直接讀保存的那一列）、「原因不合規則」「五百個表情符號」「排除是最後一件事」「檢查途中失敗」「還有別的事沒做完」「重送讓回合完成的排除」（用 `assert_last_action_replays`）、排除後不能重新指派。驗證：兩輪通過；`grep -rn NotImplementedError backend/app/modules/task` 只剩 3.2 的兩個（等 5.1） [@backend-developer]
- [ ] 5.3 併發：先寫失敗的 `IT/test_slot_actions_race.py`，PostgreSQL 用兩條真的連線：「兩位負責人處理同一份」「被指派的人同時被停用」（兩種先後）「兩個人同時做完最後兩件」（`assert_two_last_actions_complete_once`）「等待期間失去專案負責人角色」，舊分頁送出已退回的名額，以及被指派的人同時在送出別的作業時不會互等。驗證：兩輪通過，連跑 10 次沒有偶發失敗 [@backend-developer]
- [ ] 5.4 入口的大小：`frontend/nginx.conf` 的 3 MiB 清單加 `task-publications`、`task-annotation-reassignments`、`task-annotation-exclusions`。先改 `scripts/tests/nginx-task-limits.test.mjs`：三條都加進 `WIDENED` 的 `3m`，並把 `task-publications` 從「維持一般上限」的例子拿掉；再擴充 `e2e/public-entry/task-settings-request-size.spec.ts`：「經公開入口送過大的內容」。驗證：`node --test scripts/tests/nginx-task-limits.test.mjs`；依 `local-development.mdx` 起 compose 後該 E2E 通過（D9） [@backend-developer]
- [ ] 5.5 依實作校正 `docs/diagrams/architecture/` 的 `backend-modules.mdx`、`error-codes.mdx`、`endpoint-authorization.mdx` 已落地的部分；細項與標記結果的「規劃中」留到 10.7。「重新產生契約」並確認與 `api-contract.md` 一致。驗證：`pnpm check:specs`；`pnpm api:sync` 後 `git status --porcelain -- backend/openapi.json docs/diagrams/architecture/api.openapi.json frontend/src/api/generated` 沒有輸出；「後端檢查」通過 [@backend-developer]

## 6. 後端：第二次量測

- [ ] 6.1 `scripts/measure-annotation-reads.mjs` 加摘要（八種排序）與未指派清單的第一頁、最後一頁，經公開入口量整個請求、記回應大小；600,000 個名額的 SQLite 讀取進行中送一次重新指派（spec annotation-progress「兩種資料量都在上限內」）。先在 `scripts/tests/measure-annotation-reads.test.mjs` 寫失敗的判斷：超過上限以非 0 結束。驗證：主機閒置時兩種資料庫、兩種大小，各在剛啟動的行程與已經記住樣本編號用哪一種之後量，結束碼都是 0，數字貼進 PR，留給 `acceptance.md`。**超過就停下回報，不開始群組 8**（等 4、5；D5） [@backend-developer]

## 7. 前端：不依賴數字的部分（可平行，和 4 到 6 同時）

- [ ] 7.1 `frontend/src/components/ui/metric.tsx` 加可省略的 `description`，展示頁 `frontend/src/pages/dev-gallery/` 的 `primitive-sections.tsx` 與 `variant-catalog.ts` 加樣本。先改 `metric.test.tsx`、`dev-gallery-page.test.tsx`、`completeness.test.tsx`：spec component-gallery「Metric 區塊展示標籤在上數值在下」。驗證：以上與「前端檢查」 [@frontend-developer]
- [ ] 7.2 新增 `TD/progress/use-progress-params.ts`：頁碼沿用 `frontend/src/lib/use-page-params.ts`，排序沿用 `frontend/src/lib/list-sort.ts`。先寫失敗的同名測試：ui §網址狀態 的 `ap_` 每一列、八個 `ap_sort`、預設不寫、選過的階段一定寫、名單還沒讀到前不拿掉、換人與換回合的頁碼、「無效的參數安靜拿掉」「標記進度與標記結果網址上的排序無效」。驗證：`cd frontend && pnpm exec vitest run src/features/task-management/task-detail/progress` [@frontend-developer]
- [ ] 7.3 新增 `TD/progress/slot-errors.ts`、`exclusion-store.ts`、`use-slot-actions.ts`，`TD/unsaved-work.ts` 加上排除視窗。先寫失敗的同名測試：ui §沒有成功 的每一列與不認得的代碼、「三種沒有回應」「剛好有別的動作同時進行」、重新指派與排除各自的句子、「連按兩次只送一次」、`401`。驗證：`cd frontend && pnpm exec vitest run src/features/task-management/task-detail/progress` 與「前端檢查」 [@frontend-developer]

## 8. 前端：標記進度的畫面（等 6.1、7）

- [ ] 8.1 摘要與開放分頁：`TD/progress/` 的 `progress-tab.tsx`、`progress-summary-card.tsx`、`stage-switch.tsx`、`stage-progress.tsx`、`review-breakdown.tsx`、`progress-empty.tsx`，接進 `TD/task-detail-view.tsx`，**同一個 commit** 把 `annotation-progress` 從 `TD/visible-tabs.ts` 的 `NOT_OPEN` 拿掉（D13）。先寫失敗的同名測試與 `progress-tab.test.tsx`：「回合鈕帶那一回合的結果」「還沒開始的正式標記」「一筆都沒提交時沒有審核個數」、後綴、百分比照 `submissionRate` 寫到小數一位（`null` 是 0.0%）、「個數有千分位」、「未指派清單讀取失敗」、三個讀取的階段不同時一起重讀、「進行中的條件連到標記進度」在概覽出現。`task-detail-view.test.tsx`、`visible-tabs.test.ts`、`tab-not-available.test.tsx`、`frontend/src/app/task-detail-page.test.tsx` 改成標記進度不再是暫時說明，標記結果仍是。驗證：`cd frontend && pnpm exec vitest run src/features/task-management/task-detail src/app/task-detail-page.test.tsx` [@frontend-developer]
- [ ] 8.2 成員進度表：`member-progress-card.tsx`、`member-progress-table.tsx`、`quality-flag.tsx`，沿用 `LC/` 的 `list-sorting.tsx`、`sortable-head.tsx`、`sort-menu.tsx`；「操作」欄先是 `—`，按鈕在 12.1。先寫失敗的同名測試：四個表頭可以點、其他只有文字、送出 `sort` 而不自己重排、「換排序時不閃成空的」、審核員那一列、`null` 的寫法、已停用與已移除、「帳號已刪除的人」。驗證：`cd frontend && pnpm exec vitest run src/features/task-management/task-detail/progress`（等 8.1） [@frontend-developer]
- [ ] 8.3 未指派與排除：`unassigned-card.tsx`、`unassigned-table.tsx`、`exclusion-dialog.tsx`，視窗的欄位沿用 `TD/overview/dialog-text-field.tsx`。先寫失敗的同名測試：「一個人都不能選」「審核員看未指派清單」「重新指派成立」與排除成立之後的焦點、「原因不合規則」、視窗寫出是哪一筆；`frontend/src/app/task-detail-page.progress.test.tsx` 驗「打了原因就離開」。驗證：`cd frontend && pnpm exec vitest run src/features/task-management/task-detail/progress src/app/task-detail-page.progress.test.tsx` 與「前端檢查」（等 8.1） [@frontend-developer]

## 9. 前端：標記進度的 E2E 與對照

- [ ] 9.1 新增 `e2e/task-management/annotation-progress.spec.ts`：`[03-03-S224]`、`[03-03-S232]`（以 `finish-round` 準備兩個已結束的回合）、`[03-03-S233]`（以 `submit-work` 準備 3,000 份）、`[03-03-S243]`、`[03-03-S244]`、`[03-03-S248]`、`[03-03-S252]`、`[03-03-S335]`、`[03-03-S487]`、`[03-03-S463]`、`[03-03-S467]`；其餘用真的送出。390 寬走一次重新指派與排除，英文走一次；另驗 spec task-detail「兩個標記分頁的參數在別的分頁保留」。`task-detail.spec.ts`、`task-detail-tabs.spec.ts` 對標記進度的舊斷言跟著改。驗證：`pnpm --filter e2e exec playwright test task-management/annotation-progress.spec.ts --repeat-each=3` 與兩個舊檔、`task-management/next-step-links.spec.ts` 通過 [@frontend-developer]
- [ ] 9.2 新增 `e2e/task-management/annotation-progress-access.spec.ts`：審核員唯讀；標記員、沒有角色的人與系統管理員直接呼叫四個端點；`CANARY-exclusion-reason` 不在網址、瀏覽器儲存與標記員到得了的頁面。驗證：`pnpm --filter e2e exec playwright test task-management/annotation-progress-access.spec.ts` [@frontend-developer]
- [ ] 9.3 校正 `style-map.json` 裡標記進度的 selector 與任務名稱，跑 `node scripts/compare-prototype-impl.mjs openspec/changes/task-progress-results/style-map.json --frontend <網址>`；標記進度的視圖沒有登記外的差異。量不到的照 ui §版面與控制項對照 逐條看。校正 `docs/diagrams/architecture/frontend-routes.mdx` 已落地的部分。驗證：回報標記進度各視圖的輸出；`pnpm check:specs` [@frontend-developer]

- [ ] 9.4 **關卡：第一半的審查。** 併入最新的 `origin/main`，跑 14.1 的本機檢查，推上草稿 PR，CI 全部 `success`；再由主 session 以 `codex exec` 審查第一半（群組 1 到 9 的差異），結果留在 PR。Critical 與 High 由寫那段程式的角色修好、重審。驗證：PR 上有審查留言，沒有未解決的 Critical 或 High；**通過之前不開始群組 10、11**（D10） [@backend-developer]

## 10. 後端：標記結果與細項（等關卡 9.4）

- [ ] 10.1 新增 `TK/answer_names.py` 與 `TK/answer_statistics.py`，維度的名稱與順序用 `TK/answer_values.py` 的 `dimension_names`。先寫失敗的 `BT/unit/task/test_answer_names.py`（階層路徑、兩個同名而不同節點、單一標籤原樣、找不到就失敗）與 `BT/unit/task/test_answer_statistics.py`：五種呈現方式、階層標籤的完整路徑、三筆關係、母體標準差與兩種超界、「一個維度偏高、一個偏低」「分數全部相同」「有人選了無法判定」「平台名單以外的輸出類型」（`probe_output` 五種各跑一次）。驗證：兩個檔案通過 [@backend-developer]
- [ ] 10.2 `TK/repository/annotation_results.py`（2.2）加五個篩選、子列與選項，新增 `TK/service/annotation_results.py`，答案先不接。先寫失敗的 `IT/test_annotation_results.py`：「三種完成狀態」「全部被排除與全部沒有人的樣本」「多個條件一起套用」「選了爭議中」「個數和逐份的狀態相符」「標記員篩選有一個不認得」的平台那一半、改過再送時完成時間不變，總筆數、兩種查詢路徑結果相同、句數固定。驗證：兩輪通過（可和 10.1 同時） [@backend-developer]
- [ ] 10.3 新增 `TK/repository/annotation_answers.py` 與 `AnswerReader.read`，接上標記結果與成員標記細項（`TK/service/annotation_slots.py`）；自己還沒送出的那一筆在 `TK/service/own_submission_first.py`、`TK/repository/own_submissions.py`，自己的紀錄在 `annotation_work.py` 加 `own_records`，整頁一句，不逐份呼叫 `current_record`。先寫失敗的 `IT/test_annotation_answers.py`：`[03-03-S155]`、`[03-03-S227]`、「一頁一百筆各三份作答」「一頁一百筆都有自己的草稿」（兩條都數 SQL 句數，照 sd「讀答案用幾句」的四種）「讀得回空清單與空理由」「自己沒寫完的草稿」「資料壞了」「指名不是標記員的成員」「超長的編號與摘要」「摘要依介面語言」「指定的標題欄位是輸出」；`IT/test_own_submission_first.py`：`[03-03-S396]`、`[03-03-S398]` 的回應、「自己沒送出就看不到別人的答案」「送出之後看得到別人的答案」「標記細項也不顯示別人的答案」「不是自己的或已經不用做的」「同一個帳號有兩列標記員資格」與 sd 那張表的每一列，兩個端點各一次，以記號搜整個回應。**兩個測試檔同一次提交**，分支上不出現沒有這條規則的版本。驗證：兩輪通過（D2；等 10.1、10.2） [@backend-developer]
- [ ] 10.4 樣本 ID 的排序與看不出測試集：`TK/service/search_texts.py`、`TK/repository/search_texts.py`、`TK/item_summary.py` 的 `SearchEntry` 帶出並寫入 `label_sort_key`（顯示的樣本 ID 經 `sample_id_key`）與 `label_exact_key`（同一個經 `exact_key`，接 `U+001E` 與英文摘要的 SHA-256）；清單顯示列號時兩欄都是空值。**顯示 `id` 而值是空的要算缺的**，寫入時補上已有的列而不是跳過，不然升級前的任務補不到；`TK/repository/annotation_results.py` 自己寫顯示 `id` 時的 `ORDER BY`，沒有值在後、同分照 `TK/result_order.py`（D6）。先寫失敗的 `IT/test_annotation_results_sorting.py`：`[03-03-S488]`、`[03-03-S489]`、`[03-03-S490]`（四種排序，同一顆種子、兩份只有測試集不同的資料，含完成時間相同與看的人還沒送出的）、spec「標記結果同分只看畫面上的欄位」、`[03-03-S399]`；`IT/test_search_texts.py`、`IT/test_fill_search_texts.py` 加「有資料時加上排序值再補齊」「補齊之前依樣本 ID 排序」。`docs/development/workflow/local-development.mdx` 的補齊指令一節補一句。驗證：以上與 `IT/test_annotation_results_order.py` 兩輪通過，#1338 的搜尋測試斷言不改（等 10.2） [@backend-developer]
- [ ] 10.5 一致與隔離：`IT/test_annotation_consistency.py`：`[03-03-S253]`、`[03-03-S254]`（概覽、成員管理、標記進度、標記結果四處對同一份資料）；`IT/test_annotation_results_isolation.py`：「專案負責人拿得到的與不在回應裡的」「審核員拿得到的與不在回應裡的」「草稿與作廢的草稿」「有人開始審了」，含規格 03-02-S254 的標記結果那一半（#1200 移交），掃回應與 log；`IT/test_annotation_results_snapshot.py`；SQLite 的「讀取進行中寫入等得到」放 `IT/test_annotation_read_blocks_write.py`。核對 `critical-coverage.json` 的「答案隔離」有 sd §什麼一定不會出現 列的每一個檔案（`annotation_writes.py` 已在名單）。驗證：兩輪通過；`BT/lint/test_answer_isolation_paths.py` 通過；`grep -rn NotImplementedError backend/app/modules/task` 沒有本單留下的 [@backend-developer]
- [ ] 10.6 第三次量測：`scripts/measure-annotation-reads.mjs` 加標記結果（沒有篩選、最重的組合、四種排序、第一頁與最後一頁、每頁 100 筆）與細項，回應大小一起回報；四個端點全部重量，剛啟動的行程與已經記住之後各一次。驗證與停下的條件同 6.1，**超過就不開始群組 12** [@backend-developer]
- [ ] 10.7 依實作校正 `backend-modules.mdx`、`error-codes.mdx`、`endpoint-authorization.mdx`，拿掉本單剩下的「規劃中」。重新產生 `openapi.json` 與前端型別並確認與 `api-contract.md` 一致。驗證：同 5.5；`cd backend && uv run pytest tests/integration/task tests/unit/task` 兩輪通過 [@backend-developer]

## 11. 前端：答案的呈現與參數（可平行，和 10 同時；等關卡 9.4）

- [ ] 11.1 新增 `TD/answers/` 的 `answer-presentation.ts`、`answer-blocks.tsx`、`review-status-badge.tsx`、`own-pending.tsx`。先寫失敗的同名測試：五種呈現方式的標記值與統計、「關係型保留原始字串」、多種輸出類型、無法判定、不認得的呈現方式照文字畫、「一個維度偏高、一個偏低」時先看高於、「答案裡有標記語法」、三種顏色都有箭頭或文字、`band` 是 `null` 時不上色也沒有範圍字、「送出後顯示」與那一句說明的中英文、三種審核狀態。程式裡沒有輸出類型的名稱。驗證：`cd frontend && pnpm exec vitest run src/features/task-management/task-detail/answers` [@frontend-developer]
- [ ] 11.2 新增 `TD/results/use-result-params.ts`，沿用的共用檔同 7.2。先寫失敗的同名測試：ui §網址狀態 的 `ar_` 每一列、四個 `ar_sort`、「標記員篩選有一個不認得」、最多 100 人、改篩選與排序回第 1 頁、不動別的參數、「標記進度與標記結果網址上的排序無效」。驗證：`cd frontend && pnpm exec vitest run src/features/task-management/task-detail/results` 與「前端檢查」 [@frontend-developer]

## 12. 前端：細項與標記結果的畫面（等 9、10.6、11）

- [ ] 12.1 成員標記細項：`TD/progress/member-detail-card.tsx`，`member-progress-table.tsx` 的「操作」換成「查看細項」。先寫失敗的同名測試：打開與關閉的焦點、用網址打開時不搶焦點、「指名不是標記員的成員」、有藏起來的列才有那一句說明、沒有資料。驗證：`cd frontend && pnpm exec vitest run src/features/task-management/task-detail/progress` [@frontend-developer]
- [ ] 12.2 標記結果與開放分頁：`TD/results/` 的 `results-tab.tsx`、`result-filters.tsx`、`result-table-card.tsx`、`result-row.tsx`、`result-answers.tsx`、`stage-badge.tsx`、`results-empty.tsx`，篩選用 `LC/` 的 `single-filter.tsx`、`people-filter.tsx`，排序用 `list-sorting.tsx`、`sortable-head.tsx`、`sort-menu.tsx`；接進 `TD/task-detail-view.tsx`，**同一個 commit** 把 `annotation-results` 從 `NOT_OPEN` 拿掉。先寫失敗的同名測試：兩種空狀態、草稿那一列沒有「待審」、自己的草稿看得到、沒有人的樣本、勾一位就套用而選單不收合、審核員沒有選項時的按鈕、「換排序時不閃成空的」、展開的列在改篩選後仍展開、選取文字時不展開；「開著的畫面失去權限」放 `frontend/src/app/task-detail-page.results.test.tsx`。`task-detail-view.test.tsx`、`visible-tabs.test.ts`、`tab-not-available.test.tsx`、`frontend/src/app/task-detail-page.test.tsx` 改成只剩工時紀錄是暫時說明。驗證：`cd frontend && pnpm exec vitest run src/features/task-management/task-detail src/app/task-detail-page.test.tsx src/app/task-detail-page.results.test.tsx` 與「前端檢查」（可和 12.1 同時） [@frontend-developer]

## 13. 前端：標記結果的 E2E 與對照

- [ ] 13.1 新增 `e2e/task-management/annotation-results.spec.ts`，資料用 `e2e/shared/annotation-answering.ts` 與 `annotation-submission.ts` 真的送出：`[03-03-S228]`（排除後在標記進度與標記結果都找不到撤回或刪除的入口，且標記結果真的列出了樣本）、`[03-03-S28]`、`[03-03-S72]`、`[03-03-S298]`、`[03-03-S301]`、`[03-03-S302]`、`[03-03-S303]`（五位標記員）、`[03-03-S304]`、`[03-03-S306]`、`[03-03-S308]`、`[03-03-S309]`、`[03-03-S310]`（390、768、1440，長標記值）。驗證：`pnpm --filter e2e exec playwright test task-management/annotation-results.spec.ts --repeat-each=3` [@frontend-developer]
- [ ] 13.2 新增 `e2e/task-management/annotation-results-controls.spec.ts`：`[03-03-S484]`、`[03-03-S485]`、`[03-03-S486]`、`[03-03-S491]`，以及兩張表一起驗的 `[03-03-S492]`、`[03-03-S493]`、`[03-03-S494]`、`[03-03-S495]`；要驗中英文的都兩種語言各一次。驗證：該檔 `--repeat-each=3` 通過 [@frontend-developer]
- [ ] 13.3 新增 `e2e/task-management/annotation-member-detail.spec.ts`：`[03-03-S231]`、`[03-03-S246]`、`[03-03-S249]`、`[03-03-S250]`、`[03-03-S251]`、`[03-03-S330]`、`[03-03-S419]`（三處，改過再送）。`task-detail.spec.ts`、`task-detail-tabs.spec.ts` 對標記結果的舊斷言跟著改。驗證：新檔 `--repeat-each=3` 與兩個舊檔通過 [@frontend-developer]
- [ ] 13.4 新增 `e2e/task-management/annotation-own-pending.spec.ts`：`[03-03-S394]`（兩種角色、中英文）、`[03-03-S395]`、`[03-03-S397]`；`[03-03-S396]`、`[03-03-S398]` 的畫面走一次、不標編號。同時檢查瀏覽器收到的回應沒有別人的記號。驗證：該檔 `--repeat-each=3` 通過 [@frontend-developer]
- [ ] 13.5 校正 `style-map.json` 剩下的 selector，準備 ui §selector 對照 說的 `[驗收] 自己也在標記` 任務，全部視圖跑一次比對；依實作校正 `docs/diagrams/architecture/frontend-routes.mdx`，**補上 `ar_sort`** 與八個 `ap_sort`，拿掉本單的「規劃」，§已知限制 改成剩下的缺口。驗證：比對的結束碼 0，回報輸出；`pnpm check:specs` [@frontend-developer]

- [ ] 13.6 **第二半的審查。** 本機檢查與 CI 同 9.4；主 session 以 `codex exec` 審查群組 10 到 13 的差異，特別看誰看得到答案與排序看不看得出測試集。驗證：PR 上有審查留言，沒有未解決的 Critical 或 High；之後才開始群組 14（D10） [@backend-developer]

## 14. 整體檢查

- [ ] 14.1 併入最新的 `origin/main`，照 D §合併的順序 逐列對齊：遷移改接唯一的 head 後重跑 2.1 的測試；字典的統計重新數；三份共用的 delta 再對一次；契約重新產生。本機執行並回報摘要：`cd backend && uv run alembic heads` 只有一個、「後端檢查」、`pnpm api:sync` 零差異、「前端檢查」、`pnpm --filter e2e test:static`、`pnpm test:scripts`、`pnpm check:specs`、`pnpm check:er`、`pnpm check:scenarios --page 03-03`、`pnpm exec openspec validate task-progress-results --strict`；`git diff --name-only origin/main...HEAD` 沒有 `docs/specs/`、`design/` [@backend-developer]
- [ ] 14.2 推上 PR 後，以 CI 證明本機沒有跑的全部測試並回報每個 job 的連結：`backend-sqlite`、`backend-postgres`（0 skipped）、`backend-redis`、`frontend` 與 E2E 的各段、`api-contract`、`compose`、`coverage`、`scenario-coverage`。驗證：全部 `success`；有偶發失敗要查出原因，不靠重跑過關 [@backend-developer]

## 58 條的主責測試

51 列加 7 條 partial，一個編號一則。

| 在哪裡驗         | task       | 編號                                                                 | 條數 |
| :--------------- | :--------- | :------------------------------------------------------------------- | ---: |
| 後端 unit        | 4.4        | S245                                                                 |    1 |
| 後端 integration | 4.1、4.4   | S179、S229、S230、S234                                               |    4 |
| 後端 integration | 5.1、5.2   | S225、S226                                                           |    2 |
| 後端 integration | 10.3       | S155、S227、S396、S398                                               |    4 |
| 後端 integration | 10.4、10.5 | S253、S254、S399、S488、S489、S490                                   |    6 |
| E2E              | 9.1        | S224、S232、S233、S243、S244、S248、S252、S335、S463、S467、S487     |   11 |
| E2E              | 13.1       | S28、S72、S228、S298、S301、S302、S303、S304、S306、S308、S309、S310 |   12 |
| E2E              | 13.2       | S484、S485、S486、S491、S492、S493、S494、S495                       |    8 |
| E2E              | 13.3       | S231、S246、S249、S250、S251、S330、S419                             |    7 |
| E2E              | 13.4       | S394、S395、S397                                                     |    3 |

S463 與 S467 的其他情況已由 #1414 的測試標編號，本單的測試補上之後在 `scenario-ledger.json` 寫 `owner`。

## Workflow follow-up

- `acceptance-verifier` 覆蓋 58 條。S226、S229、S230 寫明是在資料庫與推導狀態的規則上驗的；S155、S227、S231、S245、S253、S254、S394、S395、S397、S484 標「部分驗證」，接手照 clarification §移出本次的驗收標準。三次量測的數字貼進 `acceptance.md`。
- `ops` 更新 `scenario-ledger.json`：S28、S72、S179、S335、S463、S467 結清；S155 → #1260、S227 → #1419、S231、S394、S395、S397、S484 → #1259、S245 與 S254 → #771、S253 → #1350。
- `ops` 在接手的 issue 加移交清單：
  - #1229：審核員那幾列的三個數字；真的有爭議與定稿之後，重跑個數與逐份狀態相符的檢查
  - #1350：`arbitration_items` 給真的數字
  - #1259：裁定、例外池的位置與歷程，對還沒送出的人一起隱藏；審核員篩選的選項；答案要經同一個出口
  - #1260：說明區是第一個看得到排除紀錄的地方，再看一次 S226、S229、S230；背景工作怎麼建立看的人要另外決定
  - #771：速度與剩餘時間，依真的速度再驗 S245
- `ops` 更新 `docs/specs/03-task-management/index.mdx` 的 03-03 實作進度。歸檔要在 #1327、#1338、#1369 的 change 歸檔之後；#1419 先歸檔時，`iaa-calculation` 的 delta 要重新對。
- PR 本文列出 ui §待維護者確認 與補寫的文字，以及部署時先跑補齊指令再換前端。
