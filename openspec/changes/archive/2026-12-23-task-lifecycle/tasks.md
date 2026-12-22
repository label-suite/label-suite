# Tasks

依據：行為看 `specs/`，做法看 [design.md](./design.md)（下稱 D）與 [system-design.md](./system-design.md)（下稱 sd），欄位看 [api-contract.md](./api-contract.md)，畫面看 [ui-design.md](./ui-design.md)，裁定看 [clarification.md](./clarification.md)。

## 怎麼分工

| 線   | 群組   | 只改這些                                                                                                                                            | 什麼時候開始                           |
| :--- | :----- | :-------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------- |
| 後端 | 2 到 6 | `backend/`、`frontend/src/api/generated/`、`docs/`（`frontend-routes.mdx` 除外）；3.3 另外改 [兩邊都會碰到的檔案](#兩邊都會碰到的檔案)              | 群組 1 之後，依序                      |
| 前端 | 7、8   | `frontend/src/`（`api/generated/` 除外）                                                                                                            | 群組 3 提交之後，和 4 到 6 平行        |
| 前端 | 9、10  | `e2e/`、`scenario-ledger.json` 以外的測試、`docs/diagrams/architecture/frontend-routes.mdx`、本 change 的 `style-map.json` 與 `ui-design.md` 例外表 | 9.1、9.2 等 2.2；其餘等 6、7、8 都完成 |
|      | 11     | 不改檔案，只檢查                                                                                                                                    | 全部完成後                             |

兩條線在同一個 worktree：各自以路徑 `git add`，不同時提交。

### 兩邊都會碰到的檔案

由 3.3 在契約那一次提交改完，之後歸前端：

- `TD/overview/use-publish-flow.ts`、`TD/overview/overview-fixtures.test-helper.ts`、`TD/overview/overview-tab.test.tsx`、`TD/overview/use-publish-task.test.tsx`
- `TD/overview/publish-store.ts`、`TD/overview/publication-errors.ts`、`TD/overview/publication-errors.test.ts`
- `e2e/shared/trial-rounds.ts`、`e2e/task-management/trial-rounds-access.spec.ts`

### 和 #1199 共用的檔案

它的 worktree `issue-1199-dataset-import` 正在實作。不互相等；後合併的那一張併入 `main` 時對齊（D13）。

| 檔案                                                                                                                                                            | 本單      | 對齊時看什麼                                                       |
| :-------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------- | :----------------------------------------------------------------- |
| `TK/service/publication.py`、`TK/schemas/publications.py` 與發布的測試                                                                                          | 3.3       | 它加缺答案的位置；`cycleNo` 的比對仍在條件檢查之前                 |
| `TK/service/overview.py`、`TK/schemas/overview.py`、`test_task_overview.py`                                                                                     | 3.2、6    | 它換掉資料集項目來源；SQL 句數照合併後的程式重新數                 |
| `TK/service/problems.py`、`TK/errors.py`、`TK/task_create_rules.py`、`backend/app/i18n/{zh-TW,en}/messages.json`，`TK/` 各層的 `__init__.py`                    | 3、5      | 兩邊都加，合起來即可                                               |
| `TK/service/dataset_sources.py`、`backend/tests/support/dataset_source.py`                                                                                      | 不改      | 本單的測試只經既有的介面使用，跟著它的版本                         |
| `backend/alembic/versions/`、`backend/tests/integration/conftest.py`、釘住 head 的遷移測試                                                                      | 2.2       | 後合併的把 revision 接到對方後面；清替身的升級要涵蓋排除紀錄表     |
| `backend/app/core/audit_registry.py`、`backend/tests/unit/test_audit_registry.py`                                                                               | 4.2       | 它登錄定版的動作，本單加原因碼                                     |
| `docs/diagrams/architecture/` 的 `data-table-dictionary.mdx`、`database-schema.er.json`、`backend-modules.mdx`、`error-codes.mdx`、`endpoint-authorization.mdx` | 2.2、6.3  | 表數與欄數照合併後重新數；決策紀錄同日的列兩邊都留                 |
| `backend/openapi.json`、`docs/diagrams/architecture/api.openapi.json`、`frontend/src/api/generated/`                                                            | 3.4、6.4  | 一律重新產生，不手動合併                                           |
| `e2e/shared/` 的 `task_db.py`、`tasks.ts`、`trial-rounds.ts`，`e2e/static/e2e-static-checks.test.mjs`                                                           | 9         | 它拿掉替身、改成帶真的資料集；本單的指令只寫名額的狀態，不依賴替身 |
| `docs/development/workflow/local-development.mdx`、`scenario-ledger.json`、`docs/specs/03-task-management/index.mdx`                                            | 6.5、歸檔 | 逐列合併，不整檔取一邊                                             |

共同約定：

- **路徑**：`TK/` 是 `backend/app/modules/task/`，`BT/` 是 `backend/tests/`，`TD/` 是 `frontend/src/features/task-management/task-detail/`。語言檔是 `frontend/src/lib/i18n/locales/{zh-TW,en}/taskDetail.json`，字面照 ui-design §文案
- **TDD**：先寫失敗的測試，確認紅燈是因為行為還沒做，再實作。測試與實作同一個 task
- **編號**：寫在測試標題的開頭（`[03-03-S<n>]`），一個編號只標在一則主責測試；下文列出編號的 task 就是它的主責。補充的測試只寫 Scenario 名稱
- **兩輪**：同一組後端測試跑 `cd backend && uv run pytest <檔案>` 與 `cd backend && TEST_DATABASE_URL=postgresql+asyncpg://... uv run pytest <檔案>`（本機 `docker run postgres:16`），PostgreSQL 那一輪 0 skipped
- **後端檢查**：`cd backend && uv run ruff check . && uv run ruff format --check . && uv run mypy --strict app tests/support && uv run lint-imports && uv run pytest -m lint -p no:xdist tests/lint && uv run pytest tests/unit/test_size_limits.py`
- **前端檢查**：`pnpm --filter frontend lint && pnpm --filter frontend typecheck && pnpm --filter frontend build`，加上這個群組改到的測試檔。只跑指定的測試檔用 `cd frontend && pnpm exec vitest run <檔案>`，或下文的 `pnpm --filter frontend exec vitest run <檔案>`；`pnpm --filter frontend test -- <檔案>` 會忽略檔名、跑完全部
- **重新產生契約**：`pnpm api:sync`，再逐欄和 `api-contract.md` 核對
- 本機只跑 task 列出的檔案。全部的測試由 PR 的 CI 證明，見群組 11
- 假資料要一眼看得出是假的；不在 worktree 建置文件站，文件只跑 `pnpm check:specs`
- 每個群組完成、檢查通過就提交

## 1. 併入 main

- [x] 1.1 確認 #1146（PR #1217）與 PR #1223 都已合併，併入 `origin/main`。#1146 先以它的分支併進來，PR 還沒合併；`origin/main` 有它之後再併一次，這一格才能打勾。核對規劃有沒有過期：規格 03-03 的 Q91 到 Q94、S370 到 S376、§任務的五個狀態與轉換 第 9 條和 `ui-design.md` §文案、§IAA 怎麼寫 逐字相同；#1146 審查之後改到的程式和 sd §分層與類別 的「修改」「沿用」兩種列對得上；遷移的 head 是哪一個。有不符就停下來回報，不自己改規劃。驗證：`cd backend && uv run alembic heads` 只有一個；`pnpm check:er && pnpm check:specs`；`pnpm exec openspec validate task-lifecycle --strict` 通過，而且沒有「Archive would refuse」 [@backend-developer]

## 2. 後端：封存的競態與排除紀錄表（可平行）

- [x] 2.1 封存草稿的競態，**先只寫測試**：新增 `BT/integration/task/test_task_delete_race.py`，以 `BT/support/task_lock.py` 的 `held_task` 驗 spec task-list「等待時被移除的負責人」「等待時只剩審核員角色」「等待時任務離開草稿」。PostgreSQL 上失敗才照 sd §封存草稿 改 `TK/service/archiving.py` 與 `TK/repository/listing.py`，並改 `BT/unit/task/test_archiving.py`；沒有失敗就只留測試。同檔加「封存有回合資料的草稿」。回報修之前 PostgreSQL 的紅燈或綠燈。驗證：該檔與 `test_task_delete.py`、`test_task_delete_rejections.py` 兩輪通過，競態連跑 10 次（D7） [@backend-developer]
- [x] 2.2 新增 `TK/models/exclusions.py` 與一個 revision（接在 1.1 確認的 head 之後）。先寫失敗的 `BT/integration/test_annotation_exclusion_migration.py`（spec database-migration「升到最新後有排除紀錄表且沒有資料」「排除紀錄表可以還原再升級」）與 `BT/integration/task/test_annotation_exclusion_schema.py`（「排除紀錄表擋下不合法的值」）。跟著改釘住 head 的遷移測試與 `BT/integration/conftest.py` 的清理順序。依實作校正 `docs/diagrams/architecture/data-table-dictionary.mdx` 與 `database-schema.er.json`：標已落地與 revision、重新數已落地的表。驗證：以上檔案、`BT/integration/test_migrations.py`、`BT/unit/test_db_comments.py` 兩輪通過；`pnpm check:er && pnpm check:specs`（sd §資料模型異動） [@dba]

## 3. 後端：先交契約（完成後前端就能開始）

- [x] 3.1 `TK/errors.py` 加兩個錯誤碼，`backend/app/i18n/zh-TW/messages.json` 與 `backend/app/i18n/en/messages.json` 加它們的訊息；`TK/task_create_rules.py` 的代碼名單（`Literal`）與 `TK/service/problems.py` 加規則代碼與固定訊息，字面照 api-contract；新增 `TK/schemas/lifecycle.py`、`TK/router/lifecycle.py` 與 `TK/service/lifecycle.py` 的介面，兩個方法先丟 `NotImplementedError`（D8）。先寫失敗的 `BT/integration/task/test_task_lifecycle_authz.py`：spec「三個動作只給專案負責人」除「等待期間失去……」以外的五個 Scenario，與「請求的形狀不對」；並改 `BT/unit/task/test_task_settings_errors.py`。驗證：以上兩輪通過，`cd backend && uv run pytest tests/unit/test_openapi.py tests/unit/test_openapi_components.py tests/unit/test_openapi_tags.py` 通過 [@backend-developer]
- [x] 3.2 `TK/schemas/overview.py` 加 `progress`、`cycles`、`rounds[].agreement`，`TK/router/overview.py` 加 `Vary: Accept-Language`；`TK/service/overview.py` 先回 `null` 與空陣列。先改 `BT/integration/task/test_task_overview.py` 與 `test_task_overview_authz.py` 的欄位集合：spec task-overview「審核員讀概覽沒有發布條件」「標記員與非成員讀不到概覽」。這裡只驗欄位的集合與遮蔽，`cycles`、`progress`、`agreement` 的值在 6.2 驗。驗證：以上兩輪通過 [@backend-developer]
- [x] 3.3 發布加必填的 `cycleNo`，比對與內容摘要直接做完：`TK/schemas/publications.py`、`TK/service/publication.py`、`TK/publication_checks.py`。先改 `BT/support/publications.py`、`BT/unit/task/test_publication_checks.py`、`BT/integration/task/` 的 `test_task_publication_authz.py`、`test_task_publication_refused.py`、`test_task_publication_replay.py`、`test_task_publication_isolation.py`：spec task-publication「停在前一輪的畫面不能發布」「退回過的草稿發布第一個回合」「請求的形狀不對」「同一個鍵帶不同內容」。同一次提交改 [兩邊都會碰到的檔案](#兩邊都會碰到的檔案)：前端送出按下當時的 `currentCycleNo`，測試資料補新的必填欄位；`publish-store.ts` 的 `PublishSteps`、`publication-errors.ts` 的 `keepsRevisionNotes`、`use-publish-flow.ts` 的 `stillOffered` 連 `currentCycleNo` 一起比（D10）。先寫會紅的測試：`publication-errors.test.ts` 驗第 1 輪 R1 的修訂紀錄在任務已是第 2 輪 R1 時不留著；`overview-tab.test.tsx` 驗第 1 輪 R1 沒收到結果的發布，讀到第 2 輪 R1 之後不再算未完成。驗證：以上後端檔案與 `test_task_publication.py`、`test_task_publication_races.py` 兩輪通過；`pnpm --filter frontend exec vitest run src/features/task-management/task-detail/overview src/app/task-detail-page.publishing.test.tsx` [@backend-developer]
- [x] 3.4 `BT/integration/task/test_iaa_isolation.py` 的名單改成 spec iaa-calculation「介面描述裡含 iaa 的名稱只有計算狀態與重試」，多一個就失敗；「以標記員身分到不了……」加重試的 `403` 與 `404`。「重新產生契約」並確認與 `api-contract.md` 一致。驗證：該檔兩輪、`BT/integration/test_exported_document.py`、「後端檢查」、`pnpm --filter frontend typecheck`、`pnpm --filter frontend exec vitest run src/features/task-management/task-detail/overview` 通過；**提交後通知前端可以開始** [@backend-developer]

## 4. 後端：收尾動作與完成檢查

- [x] 4.1 新增 `TK/run_progress.py`、`TK/repository/run_progress.py`、`TK/service/run_progress_reader.py`；`TK/repository/rounds.py` 的目前這一輪多執行的識別碼，`TK/repository/annotation_work.py` 的未完成筆數扣掉已排除的。先寫失敗的 `BT/unit/task/test_run_progress.py`（兩份條件的每一列、固定順序、沒有回合時品質指標算就緒、讀不到不是 0）與 `BT/integration/task/test_run_progress_reader.py`（已排除、已提交、未指派、未送出四種分類；停用的人已提交的照算；R2 不看 R1；試標與正式標記不相加；名額一句 SQL，審核的個數一定在它之後讀）。審核個數的契約檢查放 `BT/support/closing.py`，給 #1229、#781 用：只數沒有排除、已提交的；沒有人同時提交時，待審核加爭議不超過已提交；有一個還沒裁定的爭議時，待審核加爭議不得是 0。`BT/support/trial_rounds.py` 的 `add_trial_round` 補寫名額。驗證：以上兩輪通過（sd §五種數字） [@backend-developer]
- [x] 4.2 **先寫併發的測試**：`BT/integration/task/test_closing_actions_race.py`，兩條真的連線：「兩人都先檢查再鎖」的對照在 PostgreSQL 上停在試標中（先寫後鎖只要檢查在鎖裡面就不會卡住）；經 `run` 時恰好完成一次（spec「兩位審核員同時做完最後兩筆」「等待期間被停用的審核員」）；和停用成員交錯；和標記員提交交錯時，照 #772 的順序做提交：先寫自己的成員資格那一列、再鎖名額、最後寫紀錄，**不鎖任務**（`openspec/changes/archive/2026-12-18-submission-tables/design.md` 的 SD-2 與 D6），兩種先後都不會互相等死；另以傳入的審核讀取，在數完名額、數審核之前讓提交 commit，驗 spec「檢查進行中有人提交最後一筆」，把兩個讀取對調時這一則必須轉紅，實作時實際對調一次並回報。共用的斷言 `assert_two_last_actions_complete_once` 與 `assert_last_action_replays` 放 `BT/support/closing.py`。再實作 `TK/closing.py`、`TK/service/closing_actions.py`（`run` 在讀成員資格之後、比對狀態之前，先呼叫選填、只讀的 `replay`；查到 `Replayed[T]` 就直接回原結果。簽名照 sd §介面）、`TK/service/round_completion.py`、`TK/repository/run_progress.py` 的兩個條件式寫入、`TK/repository/memberships.py` 的 `active_id`、`TK/service/refusal.py` 的 `role` 參數，並在 `backend/app/core/audit_registry.py` 登錄三個原因碼（改 `BT/unit/test_audit_registry.py`）。驗證：以上兩輪通過，併發連跑 10 次沒有偶發失敗（D1、D12；sd §並行） [@backend-developer]
- [x] 4.3 完成檢查的規則：先寫失敗的 `BT/integration/task/test_round_completion.py`：`[03-03-S197]`（五個條件各當最後一個）、`[03-03-S200]`、`[03-03-S201]`、`[03-03-S329]`，以及 spec「還有待審就維持試標中」「待審核與待仲裁分開列」的數字（不標編號）、「從試標完成到算完」（任務狀態、計算工作與存下的結果都在資料庫看，概覽那一半在 6.2）「平台名單以外的輸出類型也能完成」「系統的轉換以系統身分記錄」「排除最後一筆作業」「審核的數字讀不到」「重送讓回合完成的那個動作」（以 `assert_last_action_replays` 驗，試標與正式標記各一次）「回合結束後才到的新動作」「計算送不進佇列時收尾動作仍成立」。驗證：兩輪通過 [@backend-developer]
- [x] 4.4 守住規則的檢查：`BT/integration/task/test_closing_actions_rollback.py`（spec「檢查途中失敗時收尾動作也不成立」，每個寫入點與 commit 各失敗一次）；`BT/lint/test_closing_actions.py`（`LockedRun` 只在一處建立，附會失敗的反例）；`BT/unit/task/test_closing_actions.py`（寫入裡自己 commit 會丟例外、commit 之後的失敗只記 log、log 沒有作答與個人資料）。驗證：以上兩輪與「後端檢查」通過；`pnpm api:sync` 後契約零差異 [@backend-developer]

## 5. 後端：退回草稿、標記完成與重試

- [x] 5.1 補完 `TK/service/lifecycle.py` 的關閉。先寫失敗的 `BT/integration/task/test_task_cycle_closure.py`：`[03-03-S236]`（比對每一張表的列）、`[03-03-S327]`、`[03-03-S202]`、`[03-03-S204]`、`[03-03-S205]`，spec「退回的理由是選填」「退回原因超過 500 字時退不回去」「原因的其他錯誤」「計算沒有結束也能退回」「正在算的計算照常算完」「試標的例外不算進結案」「品質指標還在算就擋下結案」「未指派的正式標記作業也算沒送出」「沒有任何作業不等於完成」。`BT/support/trial_rounds.py` 的 `close_current_cycle` 改走真的動作。驗證：兩輪通過（sd §三個動作） [@backend-developer]
- [x] 5.2 補完重試。先寫失敗的 `BT/integration/task/test_task_iaa_retry.py`：`[03-03-S317]`、spec「計算服務連不上」「不能重試的回合」「退回草稿後仍可重試」。驗證：該檔與未改動的 `test_iaa_retry.py` 兩輪通過 [@backend-developer]
- [x] 5.3 六個轉換與紀錄：先寫失敗的 `BT/integration/task/test_task_lifecycle_transitions.py`：`[03-03-S189]`、`[03-03-S193]`、`[03-03-S195]`、`[03-03-S196]`、`[03-03-S322]`、`[03-03-S323]`、「其餘的起點與動作都被拒絕」（逐格）。發布那幾條的行為已經有，只在這裡驗。驗證：兩輪通過 [@backend-developer]
- [x] 5.4 併發與隔離：先寫失敗的 `BT/integration/task/test_task_lifecycle_races.py`（spec「過時的畫面不能推進任務」四個、「兩個人同時重試」「等待期間失去專案負責人角色」）與 `test_task_lifecycle_isolation.py`（「退回原因與剩餘數不外露」兩個 Scenario）。驗證：兩輪通過，併發連跑 10 次；「後端檢查」通過；`grep -rn NotImplementedError backend/app/modules/task` 沒有本單留下的；`pnpm api:sync` 後契約零差異 [@backend-developer]

## 6. 後端：概覽的值與文件

- [x] 6.1 新增 `TK/round_agreement.py`。先寫失敗的 `BT/unit/task/test_round_agreement.py`：spec「每一種輸出類型各自的結果」「剛好等於門檻就是達標」、規格 S370、S371、S376 的每一種組合、`probe_output`。驗證：該檔通過（sd §讀取 的表） [@backend-developer]
- [x] 6.2 補完 `TK/service/overview.py` 與 `TK/repository/rounds.py`。先寫失敗的 `BT/integration/task/test_task_overview_progress.py`（spec「概覽給出目前這一次執行的條件與剩餘數」四個 Scenario、審核員的 `progress` 是 `null`；「還沒有人送出時審核與爭議不算完成」三個 Scenario，先看到紅燈：4.1 的條件會把這兩列算成成立、0。這一段寫在概覽的讀取，不改 `TK/run_progress.py`，`test_run_progress.py` 的數法不變）與 `test_task_overview_agreement.py`（「概覽給出每一輪怎麼結束」兩個、「改門檻不影響舊回合」「沒算完的回合沒有結果」、兩種語言的名稱、平台名單已經沒有的類型、「從試標完成到算完」由概覽讀到結果的那一半）；發布時留存的指標與門檻少了某一種輸出類型是資料壞掉，要明確失敗，不得當成沒有門檻，加一則測試。`BT/support/trial_rounds.py` 改成寫真的輸出類型的鍵、指標與門檻，不再寫 `target_agreement_overrides={}` 與 `output-0`；`test_iaa_isolation.py` 加「專案負責人與審核員看得到結果而看不到計算的細節」；每個狀態讀資料表的 SQL 句數固定，不隨回合數增加（快照自己的句子不算）。新的讀取都放進 `TaskOverviewService._read` 的快照裡；擴充 `test_task_overview_snapshot.py`：讀到一半時有人完成試標、讀到一半時有人退回草稿，得到的都是之前完整的一份。驗證：以上、`test_task_overview.py` 與 `test_task_overview_snapshot.py` 兩輪通過 [@backend-developer]
- [x] 6.3 依實作校正 `docs/diagrams/architecture/backend-modules.mdx`、`error-codes.mdx`、`endpoint-authorization.mdx`，拿掉本單的「規劃中」。驗證：`pnpm check:specs`；`grep -n '規劃' ` 三份檔案，剩下的都不是本單 [@backend-developer]
- [x] 6.4 重新產生 `openapi.json` 與前端型別並確認與 `api-contract.md` 一致。驗證：`pnpm api:sync` 後 `git status --porcelain -- backend/openapi.json docs/diagrams/architecture/api.openapi.json frontend/src/api/generated` 沒有輸出；「後端檢查」通過；`cd backend && uv run pytest tests/integration/task tests/unit/task` 兩輪通過。**結果**：契約零差異、後端檢查通過；本機只跑概覽、結案與收尾動作的檔案（SQLite 237 過、4 則只在 PostgreSQL 跑；PostgreSQL 241 過、0 skipped），`task` 的全部測試由 PR 的 CI 跑 [@backend-developer]
- [x] 6.5 `docs/development/workflow/local-development.mdx` §環境變數 的 `DATASET_SOURCE_STAND_IN_ENABLED` 那一列：把「往下走要等 #1147」改成要等標記員能提交、審核能定稿。#1199 已先拿掉這一列時不必改。驗證：`pnpm check:specs`。**結果：不改。** 2026-12-23 查過 `origin/feat/dataset-import`（`3f0882ce`），#1199 已拿掉這一列，兩邊都改只會衝突；併入時以它的版本為準 [@technical-writer]

## 7. 前端：條件、IAA 的寫法與回合表（可和 4 到 6 平行）

- [x] 7.1 新增 `TD/overview/agreement-text.ts`。先寫失敗的 `agreement-text.test.ts`：ui-design §IAA 怎麼寫 那張表的每一列、spec「兩位小數看起來一樣時多寫位數」、有標準差時的寫法、不看輸出類型的名稱。驗證：`pnpm --filter frontend exec vitest run src/features/task-management/task-detail/overview/agreement-text.test.ts` [@frontend-developer]
- [x] 7.2 新增 `TD/overview/completion-conditions.ts`，擴充 `next-step-conditions.ts` 與 `condition-list.tsx`（一列可以帶一顆按鈕）。先寫失敗的 `completion-conditions.test.ts`：`[03-03-S199]`、`[03-03-S203]`、spec「五列各寫自己的剩餘數」「個數讀不到」「結案條件的五列」，以及審核與爭議兩列的兩種樣子：還沒有人送出（`null`，寫尚無審核資料的句子，試標與正式標記各自的字）與有人送出之後（個數或「已完成」）；並改 `next-step-conditions.test.ts`：`[03-03-S60]`、「人數的兩列」「好幾種未達標時逐一提醒」、計算中與計算失敗的那一列；不認得而沒成立的條件讓測試失敗。驗證：`pnpm --filter frontend exec vitest run src/features/task-management/task-detail/overview/completion-conditions.test.ts src/features/task-management/task-detail/overview/next-step-conditions.test.ts src/features/task-management/task-detail/overview/condition-list.test.tsx` [@frontend-developer]
- [x] 7.3 `TD/overview/overview-model.ts` 的判定框與數字卡讀 `agreement`，`decision-box.tsx` 加播報，語言檔改兩句「全員送出後」（有編號與沒有編號）。先改 `overview-model.test.ts`、`decision-box.test.tsx`、`overview-metrics.test.tsx`：`[03-03-S375]`、`[03-03-S320]`、spec「判定框依最新回合說明現況」「無法判定的說明分得出原因」、四張數字卡。驗證：`pnpm --filter frontend exec vitest run src/features/task-management/task-detail/overview/overview-model.test.ts src/features/task-management/task-detail/overview/decision-box.test.tsx src/features/task-management/task-detail/overview/overview-metrics.test.tsx` [@frontend-developer]
- [x] 7.4 新增 `TD/overview/cycle-separator-row.tsx`，`trial-round-table.tsx` 一格可以有好幾行。先寫失敗的 `cycle-separator-row.test.tsx` 並改 `trial-round-table.test.tsx`：spec「回合表有兩輪以上時標出輪次」除標記員以外的 Scenario（不標編號）、「算完而且有數值的回合顯示數值與結果」「回合結果分得出計算中與失敗」「退回原因當成純文字」。驗證：`pnpm --filter frontend exec vitest run src/features/task-management/task-detail/overview/trial-round-table.test.tsx src/features/task-management/task-detail/overview/cycle-separator-row.test.tsx` [@frontend-developer]
- [x] 7.5 `TD/overview/next-step-card.tsx`：按鈕只看需要的條件、停用的原因指到沒滿足的列，拿掉語言檔三個「尚未開放」的鍵；兩種語言檔的 `overview.nextStep.dryRun.description` 改成有例外處置的新句子（字面照 ui-design §文案「下一步，試標中的說明」，`next-step-card.test.tsx` 既有的斷言跟著改）。先改 `next-step-card.test.tsx`：`[03-03-S61]`、spec「試標中那顆按鈕停用且寫出原因」「退回草稿的入口不被那兩顆的條件停用」「審核員在正式標記中的卡片」；再改 `overview-tab.test.tsx`，整頁驗 `[03-03-S316]`、`[03-03-S319]`、`[03-03-S371]`、`[03-03-S372]`、`[03-03-S376]`。驗證：`pnpm --filter frontend exec vitest run src/features/task-management/task-detail/overview` 與「前端檢查」 [@frontend-developer]

## 8. 前端：三個動作（可和 4 到 6 平行，等 7.5）

- [x] 8.1 把發布的共用部分擴充成四個動作都能用，不改行為：`TD/overview/publish-store.ts` 的「送出中」多收三個動作，是**唯一的鎖**；`TD/overview/use-overview-action.ts` 只包住這把鎖與 `read-together.ts` 的重讀、登入失效的確認，不另寫一份；抽出 `action-failure.ts`、`overview-focus.ts`、`dialog-text-field.tsx`。先寫 `use-overview-action.test.tsx`、`action-failure.test.ts`、`dialog-text-field.test.tsx`；`use-publish-task.test.tsx`、`publication-errors.test.ts`、`revision-notes-dialog.test.tsx`、`src/app/task-detail-page.publishing.test.tsx` 的斷言一個都不改。驗證：`pnpm --filter frontend exec vitest run src/features/task-management/task-detail/overview src/app/task-detail-page.publishing.test.tsx`（D9） [@frontend-developer]
- [x] 8.2 新增 `TD/overview/lifecycle-errors.ts` 與 `back-to-draft-dialog.tsx`。先寫失敗的 `lifecycle-errors.test.ts`（ui-design §沒有成功時 的每一列、不認得的代碼）與 `back-to-draft-dialog.test.tsx`（spec「退回草稿先確認」三個、「原因太長時在視窗裡說明」兩個 Scenario，不標編號；字數以碼位計、送出中欄位唯讀）。驗證：`pnpm --filter frontend exec vitest run src/features/task-management/task-detail/overview/lifecycle-errors.test.ts src/features/task-management/task-detail/overview/back-to-draft-dialog.test.tsx` [@frontend-developer]
- [x] 8.3 新增 `TD/overview/use-lifecycle-flow.ts`，接進 `overview-tab.tsx` 與 `next-step-card.tsx`。先寫失敗的 `use-lifecycle-flow.test.tsx` 並改 `overview-tab.test.tsx`：spec「三個動作送出中只送一次並顯示結果」四個、「三個動作沒有成功時說明原因」六個 Scenario、和發布共用一把鎖。驗證：`pnpm --filter frontend exec vitest run src/features/task-management/task-detail/overview` [@frontend-developer]
- [x] 8.4 `TD/overview/use-task-overview.ts`：切換語言時重讀；概覽和標頭的狀態或回合不同時再讀一次任務，一次為限。先改 `use-task-overview.test.tsx`：spec「切回概覽時任務已經完成試標」「切換語言時輸出類型的名稱跟著換」。驗證：該檔、`pnpm --filter frontend exec vitest run src/features/task-management/task-detail` 與「前端檢查」 [@frontend-developer]
- [x] 8.5 離開前先問：退回草稿的視窗與已打的原因放進 `TD/overview/publish-store.ts`，已打的原因與三個動作送出中都算未完成；`TD/unsaved-work.ts` 是唯一的入口。先寫失敗的 `frontend/src/app/task-detail-page.lifecycle.test.tsx`：spec task-lifecycle「離開前先問還沒完成的動作」三個 Scenario。驗證：`pnpm --filter frontend exec vitest run src/app/task-detail-page.lifecycle.test.tsx src/app/task-detail-page.publishing.test.tsx`（等 8.3；D9） [@frontend-developer]
- [x] 8.6 既有的缺口：設定區塊儲存或試算得到 `401` 只寫「儲存失敗」，沒有回到登入頁。`TD/settings/use-task-settings.ts` 的共用寫入改成先以 `TD/overview/read-together.ts` 的 `recheckSession` 確認登入。先在 `TD/settings/use-task-settings.test.tsx` 寫失敗的測試：登入已失效時重問一次登入狀態、交給登入的守門，不寫「儲存失敗」；登入仍有效時照舊寫失敗、內容留著；五個區塊共用的寫入與試算各一則。驗證：`pnpm --filter frontend exec vitest run src/features/task-management/task-detail/settings src/app/task-detail-page.settings.test.tsx` 與「前端檢查」（可在 1.1 之後任何時候做；D11） [@frontend-developer]

## 9. 前端：E2E

- [x] 9.1 `e2e/shared/task_db.py` 啟動時拒絕 `DATABASE_URL` 與 `e2e/test-results/` 以外的檔案。先在 `e2e/static/e2e-static-checks.test.mjs` 寫失敗的測試：spec e2e-testing 的兩個 Scenario。驗證：`pnpm --filter e2e test:static`（等 1.1） [@frontend-developer]
- [x] 9.2 `task_db.py` 加 `submit-work --count` 與 `exclude-work`，`finish-round` 接受每種輸出類型的數值；包裝放 `e2e/shared/trial-rounds.ts`。兩個新指令只寫目前這一次執行的名額。驗證：每個指令各跑一次並以 `getTaskOverview` 讀回，回報輸出（等 2.2；讀回剩餘數要等 6.2；sd §測試資料） [@frontend-developer]
- [x] 9.3 拿掉 `close-cycle` 指令，`closeCycle` 改成呼叫真的退回草稿。先改用到它的 `task-settings-sections.spec.ts`（`[03-03-S123]`）等檔案，並更新 `task_db.py`、`trial-rounds.ts` 的說明。驗證：`pnpm --filter e2e exec playwright test task-management/trial-rounds.spec.ts task-management/trial-rounds-access.spec.ts task-management/task-settings-sections.spec.ts`（等 5.1） [@frontend-developer]
- [x] 9.4 新增 `e2e/task-management/task-lifecycle.spec.ts`。一條主要旅程：由畫面發布 R1 → 結束回合（計算失敗）→ 重試 → 退回草稿 → 發布新的 R1 → 結束回合 → 開始正式標記 → 排除全部作業 → 標記完成。另外是 `[03-03-S62]`、`[03-03-S190]`、`[03-03-S191]`、`[03-03-S192]`、`[03-03-S194]`、`[03-03-S198]`（一筆已提交、其餘排除）、`[03-03-S235]`、`[03-03-S237]`、`[03-03-S238]`、`[03-03-S239]`、`[03-03-S240]`、`[03-03-S241]`、`[03-03-S315]`、`[03-03-S321]`、`[03-03-S370]`、`[03-03-S373]`；390 寬走一次退回與長原因，英文走一次標記完成。驗證：`pnpm --filter e2e exec playwright test task-management/task-lifecycle.spec.ts --repeat-each=3` 沒有偶發失敗（等 6、8） [@frontend-developer]
- [x] 9.5 新增 `e2e/task-management/task-lifecycle-access.spec.ts`：`[03-03-S318]`、`[03-03-S374]`；審核員、標記員、沒有角色的人與系統管理員直接呼叫兩個端點；`CANARY-reason` 在標記員到得了的頁面、網址與瀏覽器儲存都找不到。驗證：`pnpm --filter e2e exec playwright test task-management/task-lifecycle-access.spec.ts` [@frontend-developer]
- [x] 9.6 舊斷言照新的行為改：`task-detail.spec.ts` 的 `[03-03-S21]` 補上試標中、等待 IAA 確認與正式標記中並拿掉「wait for #1147」；`trial-rounds-refused.spec.ts` 的 `[03-03-S311]` 改成按鈕停用、清單寫出缺口，另以 API 驗平台仍會擋；`trial-rounds.spec.ts` 的 `[03-03-S331]` 不再說數值不顯示。驗證：`pnpm --filter e2e exec playwright test task-management/task-detail.spec.ts task-management/trial-rounds.spec.ts task-management/trial-rounds-refused.spec.ts`；`grep -rn '#1147' e2e frontend/src` 沒有還在等本單的說明 [@frontend-developer]

## 10. 前端：畫面對照與文件

- [x] 10.1 依實作校正 `style-map.json` 的前端 selector 與任務名稱（ui-design §selector 對照），用 9.2 的指令準備 12 個視圖的任務，跑 `node scripts/compare-prototype-impl.mjs openspec/changes/task-lifecycle/style-map.json --frontend <網址>`。沒有登記在兩張例外表的差異改到相符；原型比不到的（多種輸出類型、送出中）照 ui-design §版面與控制項對照 逐條看。驗證：結束碼 0，回報輸出 [@frontend-developer]
- [x] 10.2 依實作校正 `docs/diagrams/architecture/frontend-routes.mdx`，拿掉本單的「規劃」。驗證：`pnpm check:specs` [@frontend-developer]

## 11. 整體檢查

- [x] 11.1 併入最新的 `origin/main`，對照「和 #1199 共用的檔案」逐列對齊。本機執行並回報摘要：`cd backend && uv run alembic heads` 只有一個、「後端檢查」、「重新產生契約」零差異、「前端檢查」、`pnpm --filter e2e test:static`、`pnpm check:specs`、`pnpm check:er`、`pnpm check:scenarios --page 03-03`、`pnpm exec openspec validate task-lifecycle --strict`；`git diff --name-only origin/main...HEAD` 沒有 `docs/specs/`、`design/`；`grep -rn NotImplementedError backend/app/modules/task` 沒有本單留下的 [@backend-developer]
- [x] 11.2 推上 PR 後，以 CI 證明本機沒有跑的全部測試並回報每個 job 的連結：`backend-sqlite`、`backend-postgres`（0 skipped）、`backend-redis`、`frontend` 與 E2E 的各段、`api-contract`、`compose`、`scenario-coverage`。驗證：全部 `success`；有偶發失敗要查出原因，不靠重跑過關。證據：各 job 由併入 #1199 並歸檔後的最後一輪 CI 證明，合併前要全部 `success`，連結放在 PR #1285；前幾輪失敗的原因與修法見 `acceptance.md`「缺陷」3、4 [@backend-developer]

## 45 條的主責測試

| 在哪裡驗         | task            | 編號                                                                                                      | 條數 |
| :--------------- | :-------------- | :-------------------------------------------------------------------------------------------------------- | ---: |
| 後端 integration | 4.3、5.1 到 5.3 | S189、S193、S195、S196、S197、S200、S201、S202、S204、S205、S236、S317、S322、S323、S327、S329            |   16 |
| 前端元件測試     | 7.2、7.3、7.5   | S60、S61、S199、S203、S316、S319、S320、S371、S372、S375、S376                                            |   11 |
| E2E              | 9.4、9.5        | S62、S190、S191、S192、S194、S198、S235、S237、S238、S239、S240、S241、S315、S318、S321、S370、S373、S374 |   18 |

## Workflow follow-up

- `acceptance-verifier` 覆蓋 45 條與 S21；S197、S199、S202、S205、S329、S372 標「部分驗證」。接手的單照 clarification §移出本次的驗收標準，其中 #780 已拆成 #1228、#1229，定稿在 #1229。
- `ops` 更新 `scenario-ledger.json`。一筆只能指一張 issue，其餘寫在 `note`：S197 → #740（note：真的審核、仲裁與例外資料 #1229、#781）、S202 → #781（note：真的定稿 #1229）、S199、S205 → #781、S329 → #1229、S372 → #784；S60、S61、S62、S240、S241 與 S21 結清。S66 由 #1146 結清，本單只跑回歸。
- `ops` 在接手的 issue 加移交清單：
  - #1229、#1258、#1259、#781 共同**必做**：每一種收尾動作都經 `ClosingActionRunner`，以自己的動作跑 `assert_two_last_actions_complete_once`（PostgreSQL 兩條真的連線）；有給 `replay` 的再跑 `assert_last_action_replays`。規定同內容重送要回原結果的動作一定要給 `replay`。審查核對新的寫入有沒有收 `LockedRun`
  - #1229（由 #780 拆出）：在同一張 PR 把審核個數的接點換成真的資料，回報**每一個還沒定稿的單位，包含爭議中的**；仲裁在 #781 才有，漏掉爭議會讓試標提早完成。跑個數的契約檢查；驗 S329 與 S197、S202 的定稿
  - #781：加上仲裁與最終例外池，把爭議和待審核分開回報，補上例外的個數；「自資料集排除」的項目沒有最終答案，仍算已解決，不得因為沒有值而擋住試標完成或結案；再跑一次個數的契約檢查；S199、S205；`finish-round` 換成真的動作；啟用「推進任務生命週期」
  - #1258：排除作業與重新指派；寫入排除紀錄之前先鎖住那個名額、確認它仍未指派；停用退回的作業沒有保存原本是誰的（sd O3）
  - #1259：負責人裁定（沒有啟用中的仲裁者，或每一位啟用中的仲裁者都審過那個單位）；例外池的數字和條件清單同一份算法
  - #1260：完成後開放匯出
  - #740：在 `after_round_completed` 接通知；S197 的另一半
  - #784：真的數值與標準差、S372 的三位標記員；計算中要不要自動更新；建議排在 #781 之前
- `ops` 更新 `docs/specs/03-task-management/index.mdx` 的 03-03 實作進度。歸檔要在 #1146 的 change 歸檔之後，本單的 delta 改的是它的條文。
- PR 本文列出 ui-design 的 W1 到 W13 與 N2 到 N14。原型同步單 #1226 不擋本單。
