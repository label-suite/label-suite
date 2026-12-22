# Tasks

依據：行為看 `specs/`，做法看 [design.md](./design.md)（下稱 D）與 [system-design.md](./system-design.md)（下稱 sd），欄位看 [api-contract.md](./api-contract.md)，畫面看 [ui-design.md](./ui-design.md)（下稱 ui），裁定看 [clarification.md](./clarification.md)。

## 怎麼分工

| 線   | 群組   | 只改這些                                                                                                            | 什麼時候開始                      |
| :--- | :----- | :------------------------------------------------------------------------------------------------------------------ | :-------------------------------- |
| 後端 | 1 到 6 | `backend/`、`docs/`（`frontend-routes.mdx` 除外）、`frontend/nginx.conf`、`frontend/src/api/generated/`、`scripts/` | 依序                              |
| 前端 | 7      | `frontend/src/`（`api/generated/` 除外）                                                                            | 群組 3 提交之後，和 4 到 6 同時   |
| 前端 | 8、9   | 同上，加 `e2e/` 與 `frontend-routes.mdx`                                                                            | 量測（群組 6）通過之後            |
| 後端 | 10、11 | 同後端                                                                                                              | 關卡 9.4 通過之後                 |
| 前端 | 12     | 同前端                                                                                                              | 關卡 9.4 通過之後，和 10、11 同時 |
| 前端 | 13、14 | 同 8、9                                                                                                             | 量測（11.6）通過之後              |
|      | 15     | 不改功能，只檢查                                                                                                    | 全部完成後                        |

群組 1 到 9 是第一半（標記進度），不回傳作答；10 到 14 是第二半（標記結果與細項）。同一條分支、同一張 PR，每一半做完各送一次 Codex 審查（D10）。

兩條線在同一個 worktree：各自以路徑 `git add`，不同時提交。語言檔只由前端改；契約與生成的 client 只由後端的 task 重新產生。

共同約定：

- **路徑**：`TK/` 是 `backend/app/modules/task/`，`DS/` 是 `backend/app/modules/dataset/`，`BT/` 是 `backend/tests/`，`TD/` 是 `frontend/src/features/task-management/task-detail/`。語言檔是 `frontend/src/lib/i18n/locales/{zh-TW,en}/taskDetail.json`，字面照 ui §文案
- **TDD**：先寫失敗的測試，確認紅燈是因為行為還沒做，再實作。同一個 task 交付測試與實作
- **編號**：寫在測試標題的開頭（`[03-03-S<n>]`），一個編號只標在一則主責測試，見最後的對照表。補充的測試只寫 Scenario 名稱
- **兩輪**：同一組後端測試跑 `cd backend && uv run pytest <檔案>` 與 `cd backend && TEST_DATABASE_URL=postgresql+asyncpg://... uv run pytest <檔案>`（本機 `docker run postgres:16`），PostgreSQL 那一輪 0 skipped
- **後端檢查**：`cd backend && uv run ruff check . && uv run ruff format --check . && uv run mypy --strict app tests/support && uv run lint-imports && uv run pytest -m lint -p no:xdist tests/lint && uv run pytest tests/unit/test_size_limits.py`
- **前端檢查**：`pnpm --filter frontend lint && pnpm --filter frontend typecheck && pnpm --filter frontend build`
- **跑指定的前端測試**：`cd frontend && pnpm exec vitest run <檔案>`。`pnpm --filter frontend test -- <檔案>` 會忽略檔名、跑完全部
- **重新產生契約**：`pnpm api:sync`，再逐欄和 `api-contract.md` 核對
- 本機只跑 task 列出的檔案，全部的測試由 PR 的 CI 證明（15.2）。每個群組完成、檢查通過才提交；提交後分支上沒有紅的測試
- 假資料要一眼看得出是假的。不在 worktree 建置文件站，文件只跑 `pnpm check:specs`

## 1. 認領時核對

- [ ] 1.1 確認 #1147、#1199 都已合併，併入 `origin/main`。逐項核對 sd §需要 #1147 給的 的名稱與簽章、`assert_two_last_actions_complete_once` 與 `assert_last_action_replays`、審核個數的契約檢查、#1147 的 `submit-work` 指令、ui 沿用的 `TD/overview/` 四個檔案，#1199 的 `dataset_item`、放行清單與 30 秒等待；再查 `main` 有沒有 `TK/answer_values.py`（#774 先合併時）。把每一項「相同／不同」寫進 issue；有不同就停下回報，不自己轉接。驗證：`cd backend && uv run alembic heads` 只有一個；`pnpm check:er && pnpm check:specs`；`pnpm exec openspec validate task-progress-results --strict` 通過，而且沒有「Archive would refuse」 [@backend-developer]

## 2. 資料表

- [ ] 2.1 `TK/models/assignments.py` 加兩欄與兩個 CHECK，`TK/models/annotation_records.py` 加部分索引，一個 revision 接在 1.1 確認的 head 後面。先寫失敗的 `BT/integration/test_annotation_release_source_migration.py`：spec database-migration 的三個 Scenario。跟著改釘住 head 的遷移測試與 `BT/integration/annotation_work_rows.py`。依實作校正 `docs/diagrams/architecture/data-table-dictionary.mdx` 與 `database-schema.er.json`：兩欄與索引標已落地與 revision，欄數、外鍵與限制的條數照合併後的版本重新數。驗證：以上、`BT/integration/test_migrations.py`、`BT/unit/test_db_comments.py`、`BT/unit/test_check_constraints_match_migrations.py` 兩輪通過；`pnpm check:er && pnpm check:specs`（sd §資料模型異動） [@dba]

## 3. 契約（完成後前端就能開始）

- [ ] 3.1 四個端點的契約：`TK/schemas/annotation_progress.py`、`TK/schemas/slot_actions.py`、`TK/router/annotation_progress.py`、`TK/router/slot_actions.py`，`TK/errors.py` 四個錯誤碼與 `backend/app/i18n/{zh-TW,en}/messages.json`；service 的方法先丟 `NotImplementedError`。先寫失敗的 `BT/integration/task/test_annotation_progress_authz.py`：spec annotation-answer-access「標記員什麼都拿不到」「沒有生效角色的人得到找不到」、annotation-reassignment「各種身分送出兩個動作」被拒絕的六種，與 `422` 的形狀；並改 `BT/unit/task/test_task_settings_errors.py`。回應欄位的名稱用單元測試 `BT/unit/task/test_annotation_schemas.py` 鎖住，沒有 Email、理由、備註、作答時間與行序。驗證：以上兩輪通過；`cd backend && uv run pytest tests/unit/test_openapi.py tests/unit/test_openapi_components.py tests/unit/test_openapi_tags.py` 通過 [@backend-developer]
- [ ] 3.2 成員標記細項與標記結果的契約：`TK/schemas/annotation_results.py`（含 `answersWithheld`）、`TK/router/annotation_results.py`，細項加進 `TK/router/annotation_progress.py`；service 先丟 `NotImplementedError`。3.1 的兩個測試檔加上這兩個端點，`annotatorId` 超過 100 個是 `422`。驗證：同 3.1（等 3.1） [@backend-developer]
- [ ] 3.3 `BT/integration/task/test_iaa_isolation.py` 的名單加上階段列的 `iaaStatus`，斷言它只在這兩個 schema；spec iaa-calculation「介面描述裡含 iaa 的名稱只有計算狀態與重試」。「重新產生契約」並確認與 `api-contract.md` 一致。驗證：該檔與 `BT/integration/test_exported_document.py` 兩輪、「後端檢查」、`pnpm --filter frontend typecheck` 通過；**提交後通知前端可以開始**（等 3.1、3.2） [@backend-developer]

## 4. 後端：進度的讀取

- [ ] 4.1 新增 `TK/repository/slot_states.py`；`TK/repository/run_progress.py` 的合計改用它；`TK/run_progress.py` 加 `arbitration_items`；名額的合計從**同一句**查詢多回 `excluded`；`TK/service/run_progress_reader.py` 加 `unit_state`；契約檢查加進 `BT/support/closing.py`。先寫失敗的 `BT/integration/task/test_slot_states.py`：`[03-03-S229]`、`[03-03-S230]`（全部組合），並斷言作業數加 `excluded` 等於這個階段全部的名額、讀名額仍是一句。#1147 的 `test_run_progress_reader.py`、`test_round_completion.py`、`test_closing_actions_race.py` 除了補必填的新欄位，斷言一條都不改。驗證：以上兩輪通過（D4） [@backend-developer]
- [ ] 4.2 退回時記下來源：`TK/repository/annotation_work.py`、`TK/service/annotation_work.py`。先改 `BT/integration/task/test_annotator_work_release.py`：spec task-members「停用標記員保留已提交、退回未提交」（作業那一半）、「移除標記員的作業後果與停用相同」「退回兩次只留最後一次」，annotation-progress「先停用再移除的原因不變」，並驗是同一句 `UPDATE`。驗證：該檔與 `test_annotator_work_release_race.py`、`test_task_member_lapse.py` 兩輪通過 [@backend-developer]
- [ ] 4.3 新增 `TK/service/answer_access.py` 的 `AnswerViewer` 與 `open`（讀答案的部分在 11.3），與 `BT/lint/test_answer_payload_readers.py`。先寫失敗的 lint 測試與四個反例（spec backend-code-boundaries「繞過出口的四種寫法都被擋下」），與 `BT/integration/task/test_answer_access_open.py`：「授權之後才失去角色」。驗證：該檔兩輪、`cd backend && uv run pytest -m lint -p no:xdist tests/lint` 通過（D1） [@backend-developer]
- [ ] 4.4 新增 `TK/service/stage_runs.py`、`TK/repository/annotation_progress.py` 的成員合計、`TK/service/annotation_progress.py`。先寫失敗的 `BT/integration/task/test_annotation_progress.py`：`[03-03-S179]`（統計與可指派兩句；可指派在 4.5 完成後補斷言）、`[03-03-S234]`、「沒選過階段時停在哪裡」「不存在的回合退回預設」「退回草稿後的新一輪不帶舊的數字」「回合鈕帶那一回合的結果」的欄位、「還沒開始的正式標記」「一筆都沒提交時沒有審核個數」「停用後有提交的人仍在表上」「帳號已刪除的人」、三種排序與資料不足；每一種準備資料都核對各列相加等於合計，而且 `assignmentCount` 加 `excludedCount` 等於這個階段全部的名額；iaa-calculation「專案負責人與審核員看得到結果而看不到計算的細節」的標記進度那一半。`[03-03-S179]` 等 4.5 一起提交。驗證：兩輪通過，SQL 句數固定 [@backend-developer]
- [ ] 4.5 樣本編號與未指派清單：新增 `DS/repository/public_items.py`、`DS/service/public_values.py`，`DS/repository/public_columns.py`、`DS/service/public_columns.py`（`is_public_in_every_record(db, version_id, column)`），`TK/item_summary.py`（含 `sample_label`）、`TK/service/item_texts.py`（含 `ItemTextReader.labels(config, version_id, items)`，#773 也用它；它先做時沿用）、`TK/service/annotation_slots.py` 的未指派；`backend/pyproject.toml` 加一條放行與註解（含 `#1258` 與 `D12`），改測試裡釘住的條數。先寫失敗的 `BT/unit/task/test_item_summary.py`（規格 04-01 第 26 到 34 條每一條）、`BT/integration/dataset/test_public_values.py`（只有點名的欄位，點名假的受保護欄也沒有值）、`BT/integration/dataset/test_public_columns.py`（sd §測試 的每一種邊界：每個檔案都可公開、有一個不是；空字串、只有空白、`null`、沒有這個鍵、陣列與物件算沒有值，數字與布林算有值；零筆的檔案不影響；兩種資料庫相同；定版的版本在同一個行程裡問第二次不再看過每一筆，最多記 1,024 個）、`BT/integration/task/test_unassigned_annotations.py`：「沒有記到來源的作業寫未知」「審核員看未指派清單」「id 不能顯示時用清單位置」「兩個檔案的分類不同」「有一筆的 id 沒有值」「有一筆的 id 是空字串」「有一個檔案沒有 id 欄位」「編號太長」（後面的端點在 11.3 用同一個函式）、名單與不能派的人、分頁。驗證：以上兩輪、「後端檢查」通過（等 4.3） [@backend-developer]
- [ ] 4.6 讀到一半有人動作與隔離：`BT/integration/task/test_annotation_progress_snapshot.py`（「讀到一半有人動作時數字仍一致」，提交、排除、停用、發布各一次）與 `test_annotation_progress_isolation.py`（帶記號的草稿、作廢的草稿、標準答案、受保護欄名，掃回應與 log；「有人開始審了」）。驗證：兩輪通過；`pnpm api:sync` 後契約零差異 [@backend-developer]

## 5. 後端：重新指派與排除

- [ ] 5.1 重新指派：`TK/repository/slot_writes.py`、`TK/service/slot_actions.py`，`backend/app/core/audit_registry.py` 加兩個動作。先寫失敗的 `BT/integration/task/test_annotation_reassignment.py`：`[03-03-S225]`、「移除後又加回來的人」「重新指派成立」「重送重新指派」「階段已經結束」「編輯任務設定那一格被關掉」；並改 `BT/unit/test_audit_registry.py`。驗證：兩輪通過（sd §重新指派與排除） [@backend-developer]
- [ ] 5.2 排除：先寫失敗的 `BT/integration/task/test_annotation_exclusion.py`：`[03-03-S226]`（直接讀保存的那一列）、「原因不合規則」「五百個表情符號」「排除是最後一件事」「檢查途中失敗」「還有別的事沒做完」「重送讓回合完成的排除」（用 #1147 的 `assert_last_action_replays`）、排除後不能重新指派。驗證：兩輪通過；`grep -rn NotImplementedError backend/app/modules/task` 只剩 3.2 的兩個（等 5.1） [@backend-developer]
- [ ] 5.3 併發：先寫失敗的 `BT/integration/task/test_slot_actions_race.py`，PostgreSQL 用兩條真的連線：「兩位負責人處理同一份」「被指派的人同時被停用」（兩種先後）「兩個人同時做完最後兩件」（`assert_two_last_actions_complete_once`）「等待期間失去專案負責人角色」，以及被指派的人同時在提交別的作業時不會互等。驗證：兩輪通過，連跑 10 次沒有偶發失敗 [@backend-developer]
- [ ] 5.4 入口的大小：`frontend/nginx.conf` 的 3 MiB 清單加 `task-publications`、`task-annotation-reassignments`、`task-annotation-exclusions`。先在 `scripts/tests/nginx-task-limits.test.mjs`（#1200 先合併時已存在，補上即可）寫失敗的比對：三個路徑放寬、其他沒有；再擴充 `e2e/public-entry/task-settings-request-size.spec.ts`：「經公開入口送過大的內容」。驗證：`node --test scripts/tests/nginx-task-limits.test.mjs`；依 `local-development.mdx` 起 compose 後該 E2E 通過（D9） [@backend-developer]
- [ ] 5.5 依實作校正 `backend-modules.mdx`、`error-codes.mdx`、`endpoint-authorization.mdx` 已落地的部分；細項與標記結果的「規劃中」留到 11.7。「重新產生契約」並確認與 `api-contract.md` 一致。驗證：`pnpm check:specs`；`pnpm api:sync` 後 `git status --porcelain -- backend/openapi.json docs/diagrams/architecture/api.openapi.json frontend/src/api/generated` 沒有輸出；「後端檢查」通過 [@backend-developer]

## 6. 後端：第一次量測

- [ ] 6.1 新增 `scripts/measure-annotation-reads.mjs` 與準備資料的 `BT/support/annotation_volume.py`：直接寫出 200,000 與 600,000 個名額，後端容器限 1 GB、2 顆 CPU，兩種資料庫；量整個請求、記回應大小，600,000 個名額的 SQLite 讀取進行中送一次重新指派。先在 `scripts/tests/measure-annotation-reads.test.mjs` 以假的數字寫失敗的判斷：超過上限以非 0 結束。spec annotation-progress「兩種資料量都在上限內」：這一次量摘要（三種排序）與未指派清單的第一頁、最後一頁。驗證：主機閒置時兩種資料庫、兩種大小，各在剛啟動的行程（還沒記住樣本編號用哪一種）與已經記住之後量，結束碼都是 0，數字貼進 PR，留給 `acceptance.md`。**任何一次超過 PostgreSQL 5 秒或 SQLite 10 秒，停下回報，不開始群組 8**（等 2.1、4、5；D5） [@backend-developer]

## 7. 前端：不依賴數字的部分（可平行，和 4 到 6 同時）

- [ ] 7.1 `frontend/src/components/ui/metric.tsx` 加可省略的 `description`，展示頁的 `primitive-sections.tsx` 與 `variant-catalog.ts` 加樣本。先改 `metric.test.tsx`（沒有就新增）與 `frontend/src/pages/dev-gallery/dev-gallery-page.test.tsx`、`completeness.test.tsx`：spec component-gallery「Metric 區塊展示標籤在上數值在下」。驗證：以上與「前端檢查」 [@frontend-developer]
- [ ] 7.2 新增 `TD/progress/use-progress-params.ts` 與 `TD/list-focus.ts`。先寫失敗的同名測試：ui §網址狀態 的 `ap_` 每一列、預設不寫、選過的階段一定寫、名單還沒讀到前不拿掉、換人與換回合的頁碼、「無效的參數安靜拿掉」、焦點還給同一個控制項。驗證：`cd frontend && pnpm exec vitest run src/features/task-management/task-detail/progress src/features/task-management/task-detail/list-focus.test.tsx` [@frontend-developer]
- [ ] 7.3 新增 `TD/progress/slot-errors.ts`、`exclusion-store.ts`、`use-slot-actions.ts`，`TD/unsaved-work.ts` 加上排除視窗。先寫失敗的同名測試：ui §沒有成功 的每一列與不認得的代碼、「三種沒有回應」「剛好有別的動作同時進行」、重新指派與排除各自的句子、「連按兩次只送一次」、`401`。驗證：`cd frontend && pnpm exec vitest run src/features/task-management/task-detail/progress` 與「前端檢查」 [@frontend-developer]

## 8. 前端：標記進度的畫面（等 6.1、7）

- [ ] 8.1 摘要：`TD/progress/` 的 `progress-tab.tsx`、`progress-summary-card.tsx`、`stage-switch.tsx`、`stage-progress.tsx`、`review-breakdown.tsx`、`progress-empty.tsx`，接進 `TD/task-detail-view.tsx`。先寫失敗的同名測試與 `progress-tab.test.tsx`：「回合鈕帶那一回合的結果」「還沒開始的正式標記」「一筆都沒提交時沒有審核個數」、後綴、分母是 0、百分比與千分位的純函式（「差一份時不寫 100%」：199/200 是 99.5%、3,999/4,000 是 99.9%、4,000/4,000 是 100.0%、0/0 是 0.0%；「個數有千分位」）、「未指派清單讀取失敗」、三個讀取的階段不同時一起重讀。`task-detail-view.test.tsx`、`tab-not-available.test.tsx`、`frontend/src/app/task-detail-page.test.tsx` 改成標記進度不再是暫時說明，標記結果仍是。驗證：`cd frontend && pnpm exec vitest run src/features/task-management/task-detail src/app/task-detail-page.test.tsx` [@frontend-developer]
- [ ] 8.2 成員進度表：`member-progress-card.tsx`、`member-progress-table.tsx`、`quality-flag.tsx`；「操作」欄先是 `—`，按鈕在 13.1。先寫失敗的同名測試：個數與個人進度條用 8.1 的同一個函式、審核員那一列、`null` 的寫法、已停用與已移除、「帳號已刪除的人」、排序送出 `sort` 而不自己重排。驗證：`cd frontend && pnpm exec vitest run src/features/task-management/task-detail/progress`（等 8.1） [@frontend-developer]
- [ ] 8.3 未指派與排除：`unassigned-card.tsx`、`unassigned-table.tsx`、`exclusion-dialog.tsx`，視窗的欄位沿用 `TD/overview/dialog-text-field.tsx`。先寫失敗的同名測試：「一個人都不能選」「審核員看未指派清單」「重新指派成立」與排除成立之後的焦點、「原因不合規則」、視窗寫出是哪一筆；`frontend/src/app/task-detail-page.progress.test.tsx` 驗「打了原因就離開」。驗證：`cd frontend && pnpm exec vitest run src/features/task-management/task-detail/progress src/app/task-detail-page.progress.test.tsx` 與「前端檢查」（等 8.1） [@frontend-developer]

## 9. 前端：標記進度的 E2E 與對照

- [ ] 9.1 新增 `e2e/task-management/annotation-progress.spec.ts`。`[03-03-S224]`、`[03-03-S252]`、`[03-03-S335]` 用產品操作；`[03-03-S232]`（以 `finish-round` 準備兩個已結束的回合與正式標記）、`[03-03-S233]`、`[03-03-S243]`、`[03-03-S244]`、`[03-03-S245]`、`[03-03-S248]` 用 `submit-work` 準備。390 寬走一次重新指派與排除，英文走一次；標記進度沒有撤回入口在這裡看，不標編號（S228 的主責在 14.2）；另驗 spec task-detail「兩個標記分頁的參數在別的分頁保留」。`task-detail.spec.ts`、`task-detail-tabs.spec.ts` 對標記進度的舊斷言跟著改。驗證：`pnpm --filter e2e exec playwright test task-management/annotation-progress.spec.ts --repeat-each=3` 與兩個舊檔通過 [@frontend-developer]
- [ ] 9.2 新增 `e2e/task-management/annotation-progress-access.spec.ts`：審核員唯讀；標記員、沒有角色的人與系統管理員直接呼叫四個端點；`CANARY-exclusion-reason` 不在網址、瀏覽器儲存與標記員到得了的頁面。驗證：`pnpm --filter e2e exec playwright test task-management/annotation-progress-access.spec.ts` [@frontend-developer]
- [ ] 9.3 校正 `style-map.json` 裡標記進度的 selector 與任務名稱，跑 `node scripts/compare-prototype-impl.mjs openspec/changes/task-progress-results/style-map.json --frontend <網址>`；標記進度的視圖沒有登記外的差異。量不到的照 ui §版面與控制項對照 逐條看。校正 `docs/diagrams/architecture/frontend-routes.mdx` 已落地的部分。驗證：回報標記進度各視圖的輸出；`pnpm check:specs` [@frontend-developer]

- [ ] 9.4 **關卡：第一半的審查。** 併入最新的 `origin/main`，跑 15.1 的本機檢查，推上草稿 PR，CI 全部 `success`；再由主 session 以 `codex exec` 審查第一半（群組 1 到 9 的差異），結果留在 PR。Critical 與 High 由寫那段程式的角色修好、重審。驗證：PR 上有審查留言，沒有未解決的 Critical 或 High；**通過之前不開始群組 10、11、12**（D10） [@backend-developer]

## 10. 後端：作答的形狀（等關卡 9.4）

- [ ] 10.1 先查 `origin/main` 有沒有 `TK/answer_values.py`。**有**（#774 先合併）：確認五種形狀、碼位，以及「理由必填」「至少一筆」與預期的維度（`expected_dimensions`）是檢查的參數而不是形狀，並有純函式 `dimension_names(config)`，少了哪一個就停下回報；只補本單缺的案例，字典那一節兩邊逐字相同、只留一份。**沒有**：先寫 `BT/contracts/answer_value_cases.json` 與失敗的 `BT/unit/task/test_answer_values.py`，再建 `TK/answer_values.py`，含純函式`dimension_names(config)`（依 `TK/output_settings.json` 裡型別是 `dimension`、`dimension_list` 的欄位取名稱，不看輸出類型的名稱）；案例照 sd §作答的形狀，加上無法判定而理由是空的、清單是空的，兩個條件各有開與關；預期的維度名稱給與不給：缺一個、多一個、順序不同、空的分數清單、只有一個維度的定案值、只有一個維度的快照。兩種情況都有 `dimension_names` 的測試：一個維度、好幾個維度、沒有維度的設定、`probe_output` 用了這種欄位。字典那一節寫得和 spec annotation-answer-format 不同時停下回報。驗證：spec annotation-answer-format 前四條 Requirement 的 Scenario 全部通過（D7） [@backend-developer]
- [ ] 10.2 `TK/output_types.json` 每一種加 `presentation`、`answer_rules`，`TK/output_types.py` 載入時檢查；10.1 是「有」時只核對。先改 `BT/unit/task/test_output_types.py`：「漏登錄時服務起不來」與 `probe_output`；自己組目錄的既有測試一起補。目錄端點的回應不變。驗證：該檔、`BT/integration/task/test_task_output_type_catalog.py` 兩輪通過；`pnpm api:sync` 後契約零差異 [@backend-developer]
- [ ] 10.3 依實作校正 `data-table-dictionary.mdx` 作答結構那一節的「規劃中」字樣（10.1 是「有」時不動）。驗證：`pnpm check:er && pnpm check:specs` [@dba]

## 11. 後端：標記結果與細項（等 10）

- [ ] 11.1 新增 `TK/answer_statistics.py`，維度的名稱與順序用 `answer_values.py` 的 `dimension_names`，不另外取。先寫失敗的 `BT/unit/task/test_answer_statistics.py`：五種呈現方式、階層標籤的完整路徑、三筆關係、母體標準差與兩種超界、「一個維度偏高、一個偏低」、「分數全部相同」「有人選了無法判定」「平台名單以外的輸出類型」（`probe_output` 五種各跑一次）。驗證：該檔通過 [@backend-developer]
- [ ] 11.2 新增 `TK/repository/annotation_results.py` 與 `TK/service/annotation_results.py` 的列、狀態、五個篩選與選項，答案先不接。先寫失敗的 `BT/integration/task/test_annotation_results.py`：「三種完成狀態」「全部被排除與全部沒有人的樣本」「多個條件一起套用」「選了爭議中」「個數和逐份的狀態相符」「標記員篩選有一個不認得」的平台那一半，總筆數、兩種查詢路徑結果相同、句數固定。驗證：兩輪通過（可和 11.1 同時） [@backend-developer]
- [ ] 11.3 新增 `TK/repository/annotation_answers.py` 與 `AnswerReader.read`，接上標記結果與成員標記細項（`TK/service/annotation_slots.py`）。先寫失敗的 `BT/integration/task/test_annotation_answers.py`：`[03-03-S155]`、`[03-03-S227]`、「一頁一百筆各三份作答」「讀得回空清單與空理由」「資料壞了」「指名不是標記員的成員」「兩個檔案的分類不同」與「有一筆的 id 沒有值」在細項與標記結果各一次、「摘要的長度邊界」「摘要依介面語言」「指定的標題欄位是輸出」。驗證：兩輪通過（等 11.1、11.2） [@backend-developer]
- [ ] 11.4 自己還沒提交的那一筆：`TK/service/own_submission_first.py`、`TK/repository/own_submissions.py`。先寫失敗的 `BT/integration/task/test_own_submission_first.py`：spec「自己還沒提交的那一筆先不顯示別人的答案」四個 Scenario 與 sd 那張表的每一列，兩個端點各一次，以記號搜整個回應。這個規則只在這兩個檔、它們的測試與一處接點，刪得掉。**和 11.3 同一次提交**，分支上不出現沒有這條規則的版本。驗證：兩輪通過（D2） [@backend-developer]
- [ ] 11.5 一致與隔離：`BT/integration/task/test_annotation_consistency.py`：`[03-03-S253]`、`[03-03-S254]`（概覽、成員管理、標記進度、標記結果四處對同一份資料）；`test_annotation_results_isolation.py`：「專案負責人拿得到的與不在回應裡的」「審核員拿得到的與不在回應裡的」「草稿與作廢的草稿」「有人開始審了」，掃回應與 log；`test_annotation_results_snapshot.py`；SQLite 的「讀取進行中寫入等得到」放 `test_annotation_read_blocks_write.py`。驗證：兩輪通過，`grep -rn NotImplementedError backend/app/modules/task` 沒有本單留下的 [@backend-developer]
- [ ] 11.6 第二次量測：`scripts/measure-annotation-reads.mjs` 加標記結果（沒有篩選、最重的組合、第一頁與最後一頁、每頁 100 筆）與細項，回應大小一起回報；四個端點全部重量，剛啟動的行程與已經記住之後各一次。驗證與停下的條件同 6.1，**超過就不開始群組 13** [@backend-developer]
- [ ] 11.7 依實作校正 `backend-modules.mdx`、`error-codes.mdx`、`endpoint-authorization.mdx`，拿掉本單剩下的「規劃中」。重新產生 `openapi.json` 與前端型別並確認與 `api-contract.md` 一致。驗證：同 5.5；`cd backend && uv run pytest tests/integration/task tests/unit/task` 兩輪通過 [@backend-developer]

## 12. 前端：答案的呈現與參數（可平行，和 10、11 同時；等關卡 9.4）

- [ ] 12.1 新增 `TD/answers/answer-presentation.ts`、`answer-blocks.tsx`、`review-status-badge.tsx`。先寫失敗的同名測試：五種呈現方式的標記值與統計、「關係型保留原始字串」、多種輸出類型、無法判定、不認得的呈現方式照文字畫、「一個維度偏高、一個偏低」時先看高於、「答案裡有標記語法」、三種顏色都有箭頭或文字、`answersWithheld` 的句子整格一次、三種審核狀態。程式裡沒有輸出類型的名稱。驗證：`cd frontend && pnpm exec vitest run src/features/task-management/task-detail/answers` [@frontend-developer]
- [ ] 12.2 新增 `TD/results/use-result-params.ts`。先寫失敗的同名測試：ui §網址狀態 的 `ar_` 每一列、「標記員篩選有一個不認得」、最多 100 人、改篩選回第 1 頁、不動別的參數。驗證：`cd frontend && pnpm exec vitest run src/features/task-management/task-detail/results` 與「前端檢查」 [@frontend-developer]

## 13. 前端：細項與標記結果的畫面（等 9、11.6、12）

- [ ] 13.1 成員標記細項：`TD/progress/member-detail-card.tsx`，`member-progress-table.tsx` 的「操作」換成「查看細項」。先寫失敗的同名測試：打開與關閉的焦點、用網址打開時不搶焦點、「指名不是標記員的成員」、先不顯示的句子、沒有資料。驗證：`cd frontend && pnpm exec vitest run src/features/task-management/task-detail/progress` [@frontend-developer]
- [ ] 13.2 標記結果：`TD/results/` 的 `results-tab.tsx`、`result-filters.tsx`、`annotator-filter.tsx`、`result-table-card.tsx`、`result-row.tsx`、`result-answers.tsx`、`stage-badge.tsx`、`results-empty.tsx`，接進 `TD/task-detail-view.tsx`。先寫失敗的同名測試：兩種空狀態、草稿那一列沒有「待審」、沒有人的樣本、多選關閉才套用與鍵盤操作、選取文字時不展開；「開著的畫面失去權限」放 `frontend/src/app/task-detail-page.results.test.tsx`。`task-detail-view.test.tsx`、`tab-not-available.test.tsx`、`frontend/src/app/task-detail-page.test.tsx` 改成只剩工時紀錄是暫時說明。驗證：`cd frontend && pnpm exec vitest run src/features/task-management/task-detail src/app/task-detail-page.test.tsx src/app/task-detail-page.results.test.tsx` 與「前端檢查」（可和 13.1 同時） [@frontend-developer]

## 14. 前端：標記結果的 E2E 與對照

- [ ] 14.1 `e2e/shared/task_db.py` 的 `submit-work` 加選項：依任務設定寫每一種呈現方式的合法答案，寫入前經 `answer_values.py` 檢查；包裝放 `e2e/shared/trial-rounds.ts`。三道防線不變。驗證：每一種各寫一次並以 `listTaskAnnotationResults` 讀回；`pnpm --filter e2e test:static` [@frontend-developer]
- [ ] 14.2 新增 `e2e/task-management/annotation-results.spec.ts`：`[03-03-S228]`（排除後在標記進度與標記結果都找不到撤回或刪除的入口，且標記結果真的列出了樣本）、`[03-03-S28]`、`[03-03-S72]`、`[03-03-S298]`、`[03-03-S301]`、`[03-03-S302]`、`[03-03-S303]`（至少四位標記員）、`[03-03-S304]`、`[03-03-S306]`、`[03-03-S308]`、`[03-03-S309]`、`[03-03-S310]`（390、768、1440，長標記值）；兼任標記員的審核員走一次先不顯示的那一筆。驗證：`pnpm --filter e2e exec playwright test task-management/annotation-results.spec.ts --repeat-each=3` [@frontend-developer]
- [ ] 14.3 新增 `e2e/task-management/annotation-member-detail.spec.ts`：`[03-03-S231]`、`[03-03-S246]`、`[03-03-S249]`、`[03-03-S250]`、`[03-03-S251]`、`[03-03-S330]`。`task-detail.spec.ts`、`task-detail-tabs.spec.ts` 對標記結果的舊斷言跟著改。驗證：新檔 `--repeat-each=3` 與兩個舊檔通過 [@frontend-developer]
- [ ] 14.4 校正 `style-map.json` 剩下的 selector，全部視圖跑一次比對；依實作校正 `frontend-routes.mdx`，拿掉本單的「規劃」。驗證：比對的結束碼 0，回報輸出；`pnpm check:specs` [@frontend-developer]

- [ ] 14.5 **第二半的審查。** 本機檢查與 CI 同 9.4；主 session 以 `codex exec` 審查群組 10 到 14 的差異，特別看誰看得到答案。驗證：PR 上有審查留言，沒有未解決的 Critical 或 High；之後才開始群組 15（D10） [@backend-developer]

## 15. 整體檢查

- [ ] 15.1 併入最新的 `origin/main`，照 D §合併的順序 逐列對齊：遷移改接唯一的 head 後重跑 2.1 的測試；放行與豁免的條數、字典的統計重新數；契約重新產生。本機執行並回報摘要：`cd backend && uv run alembic heads` 只有一個、「後端檢查」、`pnpm api:sync` 零差異、「前端檢查」、`pnpm --filter e2e test:static`、`pnpm test:scripts`、`pnpm check:specs`、`pnpm check:er`、`pnpm check:scenarios --page 03-03`、`pnpm exec openspec validate task-progress-results --strict`；`git diff --name-only origin/main...HEAD` 沒有 `docs/specs/`、`design/` [@backend-developer]
- [ ] 15.2 推上 PR 後，以 CI 證明本機沒有跑的全部測試並回報每個 job 的連結：`backend-sqlite`、`backend-postgres`（0 skipped）、`backend-redis`、`frontend` 與 E2E 的各段、`api-contract`、`compose`、`scenario-coverage`。驗證：全部 `success`；有偶發失敗要查出原因，不靠重跑過關 [@backend-developer]

## 37 條的主責測試

32 列加 5 條 partial，一個編號一則。

| 在哪裡驗         | task       | 編號                                                                 | 條數 |
| :--------------- | :--------- | :------------------------------------------------------------------- | ---: |
| 後端 integration | 4.1、4.4   | S179、S229、S230、S234                                               |    4 |
| 後端 integration | 5.1、5.2   | S225、S226                                                           |    2 |
| 後端 integration | 11.3、11.5 | S155、S227、S253、S254                                               |    4 |
| E2E              | 9.1        | S224、S232、S233、S243、S244、S245、S248、S252、S335                 |    9 |
| E2E              | 14.2       | S28、S72、S228、S298、S301、S302、S303、S304、S306、S308、S309、S310 |   12 |
| E2E              | 14.3       | S231、S246、S249、S250、S251、S330                                   |    6 |

## Workflow follow-up

- `acceptance-verifier` 覆蓋 37 條。S226、S229、S230 寫明是在資料庫與推導狀態的規則上驗的；S155、S227、S231、S245、S253、S254 標「部分驗證」，接手照 clarification §移出本次的驗收標準。兩次量測的數字貼進 `acceptance.md`。
- `ops` 更新 `scenario-ledger.json`：S28、S72、S179、S335 結清；S155 → #1260、S227 → #784、S231 → #1259、S245 與 S254 → #771、S253 → #781。
- `ops` 在接手的 issue 加移交清單：
  - #1229、#781：換掉審核的接點時個數與逐份的狀態一起換，跑同一份契約檢查；#1229 填審核員那幾列的數字
  - #1259：裁定、例外池的位置與歷程；答案要經同一個出口
  - #1260：說明區是第一個看得到排除紀錄的地方，再看一次 S226、S229、S230；背景工作怎麼建立看的人要另外決定
  - #781：整份作答或快照給 `expected_dimensions`，只檢查一個爭議項的定案值時給 `None`
  - #771：速度與剩餘時間；規劃時確認要不要等本單
  - #778、#779：形狀、碼位與「理由必填、至少一筆是參數」；檢查整份作答或快照時給 `expected_dimensions`；寫入時把自己的檔案登記進檢查；用真的提交重跑準備資料的那幾列
- `ops` 更新 `docs/specs/03-task-management/index.mdx` 的 03-03 實作進度。歸檔要在 #1147、#1199 的 change 歸檔之後，本單的 delta 改的是它們的條文；#1200 或 #774 先歸檔時，`backend-code-boundaries` 的條數與 `annotation-answer-format` 要重新對。
- PR 本文列出 Q1（等維護者確認）、ui §待維護者確認 與補寫的文字。原型同步單 #1265 不擋本單。
