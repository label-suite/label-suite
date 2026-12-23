# Tasks

依據：行為看 `specs/`，做法看 [design.md](./design.md)（下稱 D）與 [system-design.md](./system-design.md)（下稱 sd），欄位看 [api-contract.md](./api-contract.md)，畫面看 [ui-design.md](./ui-design.md)，裁定看 [clarification.md](./clarification.md)。

## 怎麼分工

| 線   | 群組   | 只改這些                                                                                                                                                                                                                                                   | 什麼時候開始                                                 |
| :--- | :----- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------- |
| 後端 | 2 到 6 | `backend/`、編排檔、`.env.example`、`.github/`、`scripts/tests/`、`frontend/src/api/generated/`、`docs/`（`frontend-routes.mdx` 除外）；3.4 另外在前端的 `task-detail-fixtures.test-helper.ts` 與 `settings/settings-fixtures.test-helper.ts` 各補一個欄位 | 群組 1 之後，依序                                            |
| 前端 | 7 到 9 | `frontend/src/`（`api/generated/` 除外；左列兩個測試資料檔在 3.4 提交之後歸前端）、`e2e/`、`docs/diagrams/architecture/frontend-routes.mdx`、本 change 的 `ui-design.md` 例外表與 `style-map.json`                                                         | 群組 3 之後，和 4 到 6 平行；9.1 等 4.1，9.2 與 9.4 等群組 6 |
|      | 10     | 同上                                                                                                                                                                                                                                                       | `prototype-headings-dialog` 合併、群組 6 到 9 完成後         |

兩條線在同一個 worktree：各自以路徑 `git add`，不同時提交。

共同約定：

- **TDD**：先寫失敗的測試，確認紅燈是因為行為還沒做，再實作。測試與實作同一個 task
- **編號**：規格編號寫在測試標題的開頭（`[NN-NN-S<n>]`），一個編號只標在一則主責測試；下文列出編號的 task 就是它的主責。補充的測試只寫 Scenario 名稱
- **兩輪**：同一組後端測試跑 `cd backend && uv run pytest <檔案>` 與 `cd backend && TEST_DATABASE_URL=postgresql+asyncpg://... uv run pytest <檔案>`（本機 `docker run postgres:16`），PostgreSQL 那一輪 0 skipped
- **後端檢查**：`cd backend && uv run ruff check . && uv run ruff format --check . && uv run mypy --strict app tests/support && uv run lint-imports && uv run pytest -m lint -p no:xdist tests/lint && uv run pytest tests/unit/test_size_limits.py`
- **前端檢查**：`pnpm --filter frontend lint && pnpm --filter frontend typecheck && pnpm --filter frontend test && pnpm --filter frontend build`
- **重新產生契約**：`pnpm api:sync`，再逐欄和 `api-contract.md` 核對
- 假資料要一眼看得出是假的（D9）。不用像真的受保護內容
- 不在 worktree 建置文件站；文件只跑 `pnpm check:specs`
- 每個群組完成就提交

## 1. 併入 main

- [x] 1.1 併入 `origin/main`（規格 PR #1192 已在裡面；#1193 與 #1144 合併了也一起帶進來），解掉字典、ER 與 `scenario-ledger.json` 的衝突。驗證：`cd backend && uv run alembic heads` 只有一個；`pnpm check:er`、`pnpm check:specs`、`pnpm exec openspec validate trial-rounds --strict` 通過；`docs/specs/03-task-management/03-task-detail.mdx` 有 §業務流程「推進試標」 [@backend-developer]

## 2. 後端：資料表

- [x] 2.1 `backend/app/modules/task/models/tasks.py` 加 `current_run_cycle_id`，新增一個 revision（接在當時的 head 之後）。先寫失敗的 `backend/tests/integration/test_task_current_cycle_migration.py`：spec database-migration「任務指向目前的發布週期的欄位可升可降」的三個 Scenario。改既有的：`test_annotation_work_schema.py` 拿掉「`task` 沒有這一欄」、`test_annotation_work_migration.py` 與 `test_task_target_agreement_migration.py` 釘住的 head、`backend/tests/integration/conftest.py` 的清理順序。驗證：以上檔案、`tests/integration/test_migrations.py` 與 `tests/unit/test_db_comments.py` 兩輪通過（D6） [@dba]
- [x] 2.2 依實作校正 `docs/diagrams/architecture/data-table-dictionary.mdx` 與 `database-schema.er.json`：這一欄標已落地與 revision；`target_agreement_overrides`、`min_annotators`、`selection_manifest_ref`、`result_payload` 四處和 sd §資料模型異動 相同。驗證：`pnpm check:er && pnpm check:specs` [@dba]

## 3. 後端：先交契約（完成後前端就能開始）

- [x] 3.1 `service/conditions.py` 加 `TASK_LEADER_ONLY`，`errors.py` 與 `service/problems.py` 加三個錯誤碼與規則代碼的訊息（兩種語言，字面照 `error-codes.mdx`）。先寫失敗的 `backend/tests/integration/task/test_task_leader_condition.py` 與改 `backend/tests/unit/task/test_task_settings_errors.py`。驗證：以上兩輪通過（sd §權限檢查點） [@backend-developer]
- [x] 3.2 新增 `schemas/publications.py`、`schemas/overview.py`、`router/publications.py`、`router/overview.py`，以及 `service/publication.py`、`service/overview.py` 的介面；兩個方法先丟 `NotImplementedError`（D1）。先寫失敗的 `backend/tests/integration/task/test_task_publication_authz.py`（spec「只有專案負責人能發布」的前四個 Scenario、「請求的形狀不對」）與 `test_task_overview_authz.py`（「標記員與非成員讀不到概覽」）。驗證：以上兩輪通過，`tests/unit/test_openapi*.py` 通過 [@backend-developer]
- [x] 3.3 新增 `repository/rounds.py`；`getTask` 加 `currentRoundNo`、`canManageLifecycle` 改看角色；`getTaskSettingsDetail` 加 `latestRoundItemCount`。先改 `test_task_detail.py`、`test_task_detail_service.py`、`test_task_settings_sections_read.py`：spec task-detail「讀取任務詳情只回……」的七個 Scenario、task-settings「讀取設定帶最新回合的實際筆數」。驗證：以上與 `test_task_detail_isolation.py`、`test_task_settings_isolation.py` 兩輪通過 [@backend-developer]
- [x] 3.4 `test_iaa_isolation.py` 改成「介面描述裡恰好一個 `iaaStatus`」，不是「可以有」；`SHARED_READS` 之外加讀概覽，標記員 403、非成員 404（spec iaa-calculation 的前兩個 Scenario）。「重新產生契約」；兩個新欄位在產生的型別是必填，同一個 commit 在 `frontend/src/features/task-management/task-detail/task-detail-fixtures.test-helper.ts` 的 `taskData()` 補 `currentRoundNo: null`、`settings/settings-fixtures.test-helper.ts` 的 `settingsData()` 補 `sampling.latestRoundItemCount: null`。驗證：該檔、`tests/integration/test_exported_document.py`、「後端檢查」、`pnpm --filter frontend typecheck` 通過；**提交後通知前端可以開始** [@backend-developer]

## 4. 後端：資料集項目來源與替身

- [x] 4.1 `backend/app/core/config.py` 的 `Settings` 加 `dataset_source_stand_in_enabled` 與「有 `DATABASE_URL` 就拒絕」的檢查；超過行數上限時濃縮既有說明，不拆檔。先寫失敗的 `backend/tests/unit/test_dataset_stand_in_setting.py`（spec runtime-config「資料集替身只在非正式層可開啟」三個 Scenario，含 worker 不讀它）；清環境變數的名單加上它：`backend/tests/unit/` 的 `test_config.py`、`test_worker_assembly.py`、`test_run_daily_jobs.py`，與 `backend/tests/integration/uvicorn_process.py`。驗證：以上檔案與 `test_size_limits.py` 通過 [@backend-developer]
- [x] 4.2 新增 `dataset_items.py`、`service/dataset_sources.py`，在 `app/main.py` 啟動時寫一行警告。先寫失敗的 `backend/tests/unit/task/test_dataset_sources.py`：介面只有兩個方法、三個欄位；任務沒有宣告筆數時，替身的 `binding` 回 `None`；spec「替身的資料認得出來是假的」的後兩個 Scenario；同一個任務每次得到相同的識別碼、第 n 筆不隨總筆數改變。測試用的來源放 `backend/tests/support/dataset_source.py`：可設筆數、順序、原因，內部另放 `CANARY-GOLD-` 的假字串（D5）。驗證：該檔與「後端檢查」通過 [@backend-developer]
- [x] 4.3 `docker-compose.yml`、`.env.example`、`.github/workflows/ci.yml` 照 sd §給使用者的介面說明 的表改，`docker-compose.prod.yml` 不改。先在 `scripts/tests/ci-workflow.test.mjs` 寫失敗的三個判斷。驗證：`node --test scripts/tests/ci-workflow.test.mjs`；`docker compose config --format json` 對 spec runtime-config「只有 Lite 層編排……」三個 Scenario 各執行一次並回報輸出 [@backend-developer]
- [x] 4.4 `docs/development/workflow/local-development.mdx` §環境變數 加一列：用途、預設、誰讀、設了 `DATABASE_URL` 時不可打開；寫明沒打開時草稿不能發布，打開後發布的任務在 #1147 之前停在試標中。驗證：`pnpm check:specs` [@technical-writer]

## 5. 後端：抽樣、條件與概覽

- [x] 5.1 新增 `run_selection.py`。先寫失敗的 `backend/tests/unit/task/test_run_selection.py`：spec「同一顆種子重現同一次抽樣」「來源倒過來時清單不變」「每一筆剛好幾位而且筆數平均」（檢查每一個前綴）「一起標的人有變化」「標記員剛好等於最少標記者數」、`k = m − 1`、正式標記 80 筆 3 人得 27、27、26；取樣不足時丟例外。驗證：該檔通過（sd §抽樣與指派） [@backend-developer]
- [x] 5.2 新增 `publication_checks.py`：條件、修訂紀錄的檢查、請求摘要。先寫失敗的 `backend/tests/unit/task/test_publication_checks.py`：每一個條件成立與不成立、固定順序、只有不能發布時才有 `datasetReady`；修訂紀錄的六種錯誤；10,000 字以碼位計（含表情符號）。驗證：該檔通過（D3） [@backend-developer]
- [x] 5.3 新增 `service/publication_facts.py`，`repository/memberships.py` 加 `active_ids`。先寫失敗的 `backend/tests/integration/task/test_publication_facts.py`：順序同成員清單、平台帳號停用但任務裡啟用的人算在內、停用與移除的不算、名冊有仲裁者但都停用算沒有。驗證：兩輪通過 [@backend-developer]
- [x] 5.4 補完 `service/overview.py`。先寫失敗的 `backend/tests/integration/task/test_task_overview.py`：spec task-overview「審核員讀概覽沒有發布條件」「草稿的發布條件」、五種狀態的 `publications`、舊的一輪仍在 `rounds` 而不算進已用筆數、開始正式標記後池不變、沒有資料集時 `totalItemCount` 是 `null`、五種計算狀態；SQL 句數不隨回合數增加。`test_iaa_isolation.py` 加「專案負責人與審核員只看得到計算狀態」。驗證：兩輪與「後端檢查」通過；「重新產生契約」零差異 [@backend-developer]

## 6. 後端：發布

- [x] 6.1 `app/core/audit_registry.py` 登錄 `task.status_changed`，新增 `service/status_changes.py`。先改 `backend/tests/unit/test_audit_registry.py`，寫失敗的 `backend/tests/integration/task/test_status_changes.py`：一次一筆、不認得的狀態或原因碼被拒、狀態已變時不寫、登錄的五個值和 `statuses.py` 相同。驗證：兩輪通過 [@backend-developer]
- [x] 6.2 新增 `repository/publications.py`，補完 `service/publication.py` 與 `service/publication_events.py`。先寫失敗的 `backend/tests/integration/task/test_task_publication.py`：`[03-03-S206]`、`[03-03-S207]`、`[03-03-S208]`、`[03-03-S209]`、`[03-03-S120]`、`[03-03-S210]`、`[03-03-S256]`、`[03-03-S328]`、`[03-03-S214]`、`[03-03-S215]`、`[03-03-S216]`、`[03-03-S212]`，以及 spec「發布成功的回應」「退回草稿之後開新的一輪」「發布時留存每個輸出類型的指標與生效門檻」（含平台名單以外的類型）「以替身發布」「平台帳號停用但任務裡仍啟用……」。驗證：兩輪通過（D2；sd §發布的交易） [@backend-developer]
- [x] 6.3 被擋下的條件：先寫失敗的 `backend/tests/integration/task/test_task_publication_refused.py`：`[03-03-S221]`、`[03-03-S263]`、`[03-03-S313]`，以及 S211、S213、S217、S218、S219、S311、S312 的 API 那一半（不標編號）、「修訂紀錄的其他錯誤」「還在算或算失敗時擋下發布」「算完但沒有數值時可以發布」「同時缺修訂紀錄、標記員與資料池」「條件和發布的結果一致」、dataset-item-source 的「沒有來源時不能發布」「資料集還沒準備好」「識別碼重複或少一筆」；每一次都確認什麼都沒寫。驗證：兩輪通過 [@backend-developer]
- [x] 6.4 重送、紀錄與隔離：先寫失敗的 `test_task_publication_replay.py`（`[03-03-S223]`、「同一個鍵帶不同內容」「狀態不允許發布」「畫面上的回合已經過時」）與 `test_task_publication_isolation.py`（`[03-03-S260]`、`[03-03-S274]`、`[03-03-S275]`、「被拒絕與重送不寫紀錄」、spec「發布的回應與日誌不透露樣本與修訂紀錄」兩個 Scenario、「概覽的回應找不到樣本與種子」），都在 `backend/tests/integration/task/`。驗證：兩輪通過 [@backend-developer]
- [x] 6.5 故障注入：`backend/tests/integration/task/test_task_publication_rollback.py`，`[03-03-S222]`。先數一次成功發布的寫入句數，再讓每一句與 commit 各失敗一次，R1、R2 與正式標記都跑；失敗後同一個鍵能發布成功。驗證：兩輪通過（D9） [@backend-developer]
- [x] 6.6 並行：`backend/tests/integration/task/test_task_publication_races.py`：spec「兩位負責人同時發布」「同一個請求同時送達兩次」「停用標記員和發布同時發生」「儲存抽樣設定和發布同時發生」「發布途中失去專案負責人角色」，以及等不到鎖時的 `409`。驗證：兩輪通過，連跑 10 次沒有偶發失敗（sd §並行） [@backend-developer]
- [x] 6.7 規模：`backend/tests/integration/task/test_task_publication_volume.py` 鎖住 sd §抽樣與指派 前兩種規模的 SQL 句數。驗證：兩輪通過 [@backend-developer]
- [x] 6.8 依實作校正 `docs/diagrams/architecture/backend-modules.mdx`、`error-codes.mdx`、`endpoint-authorization.mdx`，拿掉本單的「規劃中」。驗證：`pnpm check:specs`；「重新產生契約」零差異；`cd backend && uv run pytest -m 'not redis and not lint'` 兩輪與「後端檢查」通過；`grep -rn NotImplementedError backend/app/modules/task` 沒有本單留下的 [@backend-developer]

## 7. 前端：概覽的資料與沒有標題的元件（可和 4 到 6 平行）

路徑省略 `frontend/src/features/task-management/task-detail/`；語言檔是 `frontend/src/lib/i18n/locales/{zh-TW,en}/taskDetail.json`，字面照 ui-design §文案。

- [x] 7.1 新增 `overview/use-task-overview.ts`，`overview/overview-tab.tsx` 改成自己讀；測試資料放 `overview/overview-fixtures.test-helper.ts`。先寫失敗的 `use-task-overview.test.tsx` 並改 `overview-tab.test.tsx`：第一次載入的骨架、失敗只影響這個分頁、重讀失敗保留舊畫面、403 與 404 交給頁面。驗證：以上檔案通過（D7） [@frontend-developer]
- [x] 7.2 `overview/overview-model.ts` 的判定框與數字卡改讀概覽，`decision-box.tsx`、`overview-metrics.tsx` 可帶值；「下一步」與回合表的部分先不動（D8）。先改 `overview-model.test.ts`、`decision-box.test.tsx`、`overview-metrics.test.tsx`：spec「判定框依任務狀態說明現況」三個 Scenario 與「四張數字卡……」六個 Scenario。驗證：以上檔案通過 [@frontend-developer]
- [x] 7.3 `overview/sample-pool-split.tsx` 加色段與圖例。先改 `sample-pool-split.test.tsx`：spec「樣本池分配……」六個 Scenario；減少動態效果時沒有動畫。驗證：該檔通過 [@frontend-developer]
- [x] 7.4 新增 `overview/next-step-conditions.ts`，`overview/condition-list.tsx` 加每列的 `id` 與 `data-testid`。先寫失敗的 `next-step-conditions.test.ts` 並改 `condition-list.test.tsx`：spec「草稿的條件清單……」四個與「等待 IAA 確認時兩個動作……」兩個 Scenario、兩個審核員條件合成一列、兩個都不成立時先寫差幾位、不認得而沒成立的條件讓測試失敗。函式依狀態分開、回傳有順序的群組，頭尾留給 #1147。驗證：以上檔案通過（ui-design §元件樹） [@frontend-developer]
- [x] 7.5 `task-detail-header.tsx` 與 `stage-label.ts` 加回合數；`settings/sampling/sampling-view.tsx` 顯示實際筆數，編輯的初值不變。先改 `task-detail-header.test.tsx`、`stage-label.test.ts`、`sampling-view.test.tsx`、`sampling-form.test.ts`：spec「標頭的階段與概覽同源」「已建立的回合顯示實際筆數」「回到草稿後顯示存著的值」、實際 3 筆時的小樣本忠告。驗證：以上檔案與「前端檢查」通過 [@frontend-developer]

## 8. 前端：發布的 hook（可和 4 到 6 平行）

- [x] 8.1 新增 `overview/publication-errors.ts`：錯誤碼與條件對到語言檔的鍵與畫面反應。先寫失敗的 `publication-errors.test.ts`：ui-design §發布被拒絕 的每一列、資料池與人數之間的「；」；`400 TASK_PUBLICATION_INVALID` 永遠不當成結果不明：不認得的代碼略過、認得的照樣說明，一個都不認得時用「任務剛剛有變動」；其他狀態碼的不認得錯誤碼才當成結果不明。驗證：該檔通過 [@frontend-developer]
- [x] 8.2 新增 `overview/use-publish-task.ts`。先寫失敗的 `use-publish-task.test.tsx`：連按只送一次；重送鍵在斷線、`500` 而且內容沒改時沿用，得到 `400`、`409`、成功或改了內容就換新；成功與被拒絕都重讀五份資料；任務與概覽都讀回來才解除送出中。驗證：該檔通過（D7） [@frontend-developer]
- [x] 8.3 成員異動、審核名冊與抽樣設定儲存後讓概覽重讀：`members/use-member-actions.ts`、`settings/use-task-settings.ts`、`settings/review/use-review-save.ts`。先改各自的測試。驗證：「前端檢查」通過 [@frontend-developer]

## 9. 前端：E2E 的準備與既有測試補標

- [x] 9.1 `e2e/playwright.config.ts` 自起的後端加 `DATASET_SOURCE_STAND_IN_ENABLED: "true"`。先在 `e2e/static/e2e-static-checks.test.mjs` 寫失敗的測試：spec e2e-testing 的兩個 Scenario。驗證：`pnpm --filter e2e test:static`（等 4.1） [@frontend-developer]
- [x] 9.2 `e2e/shared/task_db.py` 的 `add` 加一個選填參數 `--record-count`（宣告的筆數，沒帶時和現在一樣不寫；沒有它替身就沒有資料集），`e2e/shared/tasks.ts` 的 `NewTask` 跟著加 `recordCount`。另加三個指令：`finish-round`（結束最新回合，`--iaa pending|failed|computed|uncomputable`，任務變成等待 IAA 確認；`computed` 的數值是固定的假值）、`close-cycle`（關閉目前這一輪，任務回到草稿）與 `set-pool`（直接寫抽樣筆數與宣告的筆數；儲存與發布都至少留 1 筆，池是 0 的狀態從 API 做不出來）。包裝放新檔 `e2e/shared/trial-rounds.ts`，含以 API 發布 R1 與設定抽樣筆數的函式；不改 `e2e/shared/task-settings.ts`。驗證：每個指令各跑一次並以 `getTaskOverview` 讀回，回報輸出；`pnpm --filter e2e test:static`（等群組 6；D9） [@frontend-developer]
- [x] 9.3 既有測試補標編號：先找出已經驗到的那一則，只加編號，不改斷言。`[03-02-S224]`、`[03-02-S225]`（`task-new/` 第四步）、`[03-03-S353]`、`[03-03-S355]`、`[03-03-S357]`、`[03-03-S358]`、`[03-03-S359]`（`task-settings-thresholds.spec.ts` 與標記說明的測試）。補一種情況：`task-invitations.spec.ts` 的 `[03-03-S167]` 加「那個帳號已經是審核員」、同檔加 `[03-03-S366]`；`settings/guideline/guideline-editor.test.tsx` 加 `[03-03-S354]` 的超過大小與超過個數；`task-settings-thresholds.spec.ts` 加 `[03-03-S356]`，三種改法各一次，含只改大分類。驗證：以上檔案通過；`pnpm check:scenarios --page 03-02,03-03 --expand` 不再把它們列為 `UNMATCHED`（可在 1.1 之後任何時候做） [@frontend-developer]
- [x] 9.4 `e2e/task-management/task-detail.spec.ts` 標題寫「this change's half」的 `[03-03-S12]`、`[03-03-S15]`、`[03-03-S18]`、`[03-03-S20]`、`[03-03-S66]`、`[03-03-S68]` 拿掉那句限制，以 9.2 準備的任務補上回合數、分數、色段與三段摘要，S18、S68 註明真實總筆數等 #1199；`[03-03-S123]` 加在 `task-settings-sections.spec.ts`。按鈕與「尚未開放」的斷言留到 10.9。驗證：只跑這七個編號，`pnpm --filter e2e exec playwright test task-management/task-detail.spec.ts task-management/task-settings-sections.spec.ts -g "S12\]|S15\]|S18\]|S20\]|S66\]|S68\]|S123\]"` 通過（等 7.5、9.2） [@frontend-developer]

## 10. 前端：對話框、標題與旅程（等 `prototype-headings-dialog` 合併）

- [x] 10.1 併入 `origin/main`，確認 `frontend/src/components/ui/dialog.tsx` 已是原型的樣子。拿掉 `ui-design.md` 的 E3 列與「版面與控制項對照」裡的 E3，以及 `style-map.json` 登記 E3 的項目；標題照合併後的共用樣式。驗證：`node scripts/compare-prototype-impl.mjs openspec/changes/trial-rounds/style-map.json --prototype-only` 結束碼 0；`grep -rn E3 openspec/changes/trial-rounds/style-map.json` 沒有結果（D8） [@frontend-developer]
- [x] 10.2 `overview/trial-round-table.tsx` 改用 `components/ui/data-table.tsx` 並接上資料；拿掉語言檔的 `rounds.unavailable`。先改 `trial-round-table.test.tsx`：spec「試標回合歷程一個回合一列……」七個 Scenario。驗證：該檔通過 [@frontend-developer]
- [x] 10.3 `overview/next-step-card.tsx` 與 `overview-model.ts` 的「下一步」：按鈕依條件可用、寫出 R{n}、停用的原因、審核員的版本。先改兩者的測試：spec「專案負責人的推進按鈕……」五個、「下一步卡片依狀態……」三個、「審核員的下一步卡片……」兩個 Scenario。驗證：以上檔案通過 [@frontend-developer]
- [x] 10.4 新增 `overview/publish-confirm-dialog.tsx`。先寫失敗的 `publish-confirm-dialog.test.tsx`：spec「沒有啟用中的仲裁者時先確認再發布」三個 Scenario、兩種發布各自的標題與按鈕。驗證：該檔通過 [@frontend-developer]
- [x] 10.5 新增 `overview/revision-notes-dialog.tsx`。先寫失敗的 `revision-notes-dialog.test.tsx`：spec「修訂紀錄對話框逐欄說明缺什麼」四個 Scenario、改動某一欄就清掉它的錯誤、點遮罩不關、送出中欄位唯讀、字數以碼位計。驗證：該檔通過 [@frontend-developer]
- [x] 10.6 在 `overview/overview-tab.tsx` 接起來：先確認、再填、再送出；通知與焦點。先改 `overview-tab.test.tsx`：spec「送出中只送一次並說明結果」與「發布被擋下時說明原因並更新畫面」的七個 Scenario。驗證：該檔與「前端檢查」通過 [@frontend-developer]
- [x] 10.7 新增 `e2e/task-management/trial-rounds.spec.ts`：由畫面發布 R1、結束回合、填修訂紀錄發布 R2、結束、開始正式標記的一條旅程，與回合表的 `[03-03-S24]`、`[03-03-S58]`、`[03-03-S59]`、`[03-03-S331]`；spec「成員改變後回到概覽」；390 寬與英文各走一次 R1。驗證：該檔通過，連跑 3 次沒有偶發失敗 [@frontend-developer]
- [x] 10.8 新增 `e2e/task-management/trial-rounds-refused.spec.ts`：`[03-03-S211]`、`[03-03-S213]`、`[03-03-S217]`、`[03-03-S218]`、`[03-03-S219]`、`[03-03-S220]`、`[03-03-S311]`、`[03-03-S312]`、`[03-03-S314]`。資料池的準備：S217 是 2 筆、每回合 1 筆，發布 R1 後結束；S218、S219 在 R1 結束後以 `set-pool` 把宣告的筆數改成已用的筆數，S219 的 R1 用 `computed`；S220 以 `set-pool` 把抽樣筆數設成總筆數。驗證：該檔通過，連跑 3 次沒有偶發失敗 [@frontend-developer]
- [x] 10.9 舊斷言與資料隔離：`task-detail.spec.ts` 裡「推進操作尚未開放」「試標回合資料尚未開放。」「這個動作需要的條件尚未開放。」與沒有 R{n} 的按鈕名稱照新的 spec 改，`[03-03-S21]` 補草稿的條件清單、其餘註明等 #1147；`task-detail-access.spec.ts` 同樣核對。`task-settings-sections.spec.ts` 加 `[03-03-S257]`、`[03-03-S258]`、`[03-03-S259]`，行為已經做好，只補驗。驗證：三個檔全部通過 [@frontend-developer]
- [x] 10.10 新增 `e2e/task-management/trial-rounds-access.spec.ts`：審核員的唯讀卡片與沒有條件清單；標記員與沒有角色的人直接打開、直接呼叫兩個端點；含 `CANARY-note` 的修訂紀錄在審核員與標記員到得了的頁面、網址與瀏覽器儲存都找不到。驗證：該檔通過（Hard Rule 6） [@frontend-developer]
- [x] 10.11 依 ui-design §selector 對照 校正 `style-map.json` 的 selector 並比對：`node scripts/compare-prototype-impl.mjs openspec/changes/trial-rounds/style-map.json --frontend <網址>`，沒有登記的差異改到相符。依實作校正 `docs/diagrams/architecture/frontend-routes.mdx`，拿掉本單的「規劃」。驗證：結束碼 0，回報輸出；`pnpm check:specs` 通過 [@frontend-developer]

## 11. 整體檢查

- [x] 11.1 併入最新的 `origin/main` 後依序執行並回報摘要：`uv run alembic heads` 只有一個；後端兩輪全部、「後端檢查」、「重新產生契約」零差異、「前端檢查」、`pnpm --filter e2e exec playwright test task-management public-entry`、`pnpm --filter e2e test:static`、`pnpm check:specs`、`pnpm check:er`、`pnpm test:scripts`、`pnpm check:scenarios --page 03-02,03-03`、`pnpm exec openspec validate trial-rounds --strict`；`git diff --name-only origin/main...HEAD` 沒有 `docs/specs/`、`design/`。本機跑不動的，寫明由 PR 的哪個 CI job 證明 [@backend-developer]
  - 證據：CI run 51105776732（`17a09cc9`）證明後端兩輪（兩種資料庫）、「後端檢查」、「前端檢查」與整套 E2E；併入最新 `origin/main` 之後主 session 跑過 `pnpm check:er`、`pnpm check:specs`、`node scripts/check-citations.mjs --strict`、`node scripts/check-flows.mjs`；歸檔時 ops 自己跑 `uv run alembic heads`（只有 `e2c94b7d10a6` 一個）、`pnpm exec openspec validate trial-rounds --strict`（通過）、`pnpm check:scenarios --page 03-02,03-03`（結清後沒有本單的 NO_OWNER、EXPIRED 或 UNMATCHED），`git diff --name-only origin/main...HEAD` 沒有 `docs/specs/` 與 `design/` 的檔案；`docs/specs/03-task-management/index.mdx` 只改 03-03 的實作進度欄
  - 最後一個 commit 的 CI 要等推上去之後的那一輪（run 編號在 PR 的檢查頁）；`17a09cc9` 之後還有 `b8ea7736`、`95c5505d`（程式與測試）、驗收報告、併入 `origin/main` 與歸檔，這些要靠推上去之後最後一個 commit 的那一輪 CI 證明，本條不宣稱它已通過

## Workflow follow-up

- `acceptance-verifier` 覆蓋 37 條，以及 S12、S15、S18、S20、S21、S66、S68 接手的那一半；S274、S275、S18、S68 標「部分驗證 → #1199」，S21 標「部分驗證 → #1147」。
- `ops` 結清 `scenario-ledger.json`：S24、S58、S59、S120、S123、S331 與 S12、S15、S20、S66 結清；S18、S68 改指 #1199，S21 改指 #1147；S255 指 #770，S274、S275 指 #1199；原指 #768 的 S60、S61、S62、S240、S241 改指 #1147。
- `ops` 更新 `docs/specs/03-task-management/index.mdx` 的 03-02 與 03-03 實作進度。
- `ops` 移交：#740 在 `after_run_published` 送出「你被分配標記清單」；#1199 補外鍵之前先清掉替身的輪（D4），並驗真實受保護紀錄；#1147 接條件清單的其餘列、輪次分隔列、數值的寫法，並把 E2E 的 `finish-round`、`close-cycle` 換成真的動作（`set-pool` 留著）。
- PR 本文列出 ui-design 的 W1 到 W11、N1 到 N7，以及 clarification Q1 的挑人規則。
- 本單改到 `scripts/tests/` 與 `.github/`，合併前要等 `hooks (macos-latest)`。
