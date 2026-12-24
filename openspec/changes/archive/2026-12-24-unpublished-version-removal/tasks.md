# Tasks

依據：行為看 `specs/`，決定與風險看 [design.md](./design.md)（下稱 D），做法看 [system-design.md](./system-design.md)（下稱 sd），既有端點的行為看 [api-contract.md](./api-contract.md)，裁定看 [clarification.md](./clarification.md)。

縮寫：`DS/` 是 `backend/app/modules/dataset/`，`TK/` 是 `backend/app/modules/task/`，`BT/` 是 `backend/tests/`，`AR/` 是 `docs/diagrams/architecture/`。

## 順序與會改到的檔案

一位後端開發者依序做，一個群組做完才做下一個。每個群組結束時檢查全過，可以提交。

| 群組             | 會改到的程式檔案                                                                                                                                                                                                                                                                                                                  | 和 #778 重疊                                                            | 和 #774 重疊                                     |
| :--------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------- | :----------------------------------------------- |
| 1 核對與試做     | 只有本 change 的文件；試做的檔案放在工作目錄外，不提交                                                                                                                                                                                                                                                                            | 無                                                                      | 無                                               |
| 2 結構與保護     | 新的 migration；`DS/models/versions.py`、`DS/value_sets.py`、`DS/repository/imports.py`、`DS/service/importing.py`、`DS/service/drafts.py`、`TK/models/run_items.py`；`BT/integration/dataset_rows.py` 與其他直接寫版本列的測試輔助；各降版測試                                                                                   | **有**：`importing.py`、`drafts.py`、migration                          | **有**：migration、降版測試、`triggers_lifted`   |
| 3 刪除一個版本   | 新的 `DS/service/replaced_versions.py`、`DS/repository/replaced_versions.py`、`TK/service/dataset_removal.py`、`TK/repository/dataset_usage.py`；`DS/repository/private_items.py`、`DS/repository/drafts.py`、`DS/service/drafts.py`、`DS/service/__init__.py`、`backend/app/core/audit_registry.py`、`backend/pyproject.toml`    | **有**：`drafts.py`；`__init__.py` 只加一行                             | `audit_registry.py`、`pyproject.toml` 可能同時改 |
| 4 送出與每日清理 | `TK/tasks.py`、`TK/service/dataset_removal.py`、`TK/service/dataset_update.py`、`backend/app/worker.py`                                                                                                                                                                                                                           | 無                                                                      | 無                                               |
| 5 讀取           | 新的 `DS/service/whole_version.py`、`TK/service/dataset_rereading.py`；`DS/errors.py`、`DS/service/` 的 `version_preview`、`bound_files`、`lineage`、`source`、`answer_gaps`；`TK/service/` 的 `dataset_reading`、`dataset_lineage`、`dataset_sources`、`dataset_import_plan`、`settings_update`、`task_create`；`pyproject.toml` | **有**：`DS/service/` 的讀取與轉出；名單要列它的 `version_column_facts` | 無                                               |
| 6 洩漏與收尾     | `BT/integration/test_dataset_leak_scan.py`、`critical-coverage.json`、`scenario-ledger.json`、`CHANGELOG.md`、`scripts/measure-dataset-import.mjs`                                                                                                                                                                                | 兩個 JSON 與 `CHANGELOG.md`                                             | 同左                                             |
| 7 整體檢查       | 只有檢查抓到的修正                                                                                                                                                                                                                                                                                                                | 無                                                                      | 無                                               |

**能不能和別張單同時做**：第 1 組的 1.2 到 1.4 可以現在做。第 2 組起要等 #774、#778 都合併。之後別張單只要不改 `DS/`、`TK/`、`backend/app/core/`、migration，就可以同時做；要改其中之一的，照 `AGENTS.md` §Project Board and Dispatch 不能並行。

## 共同約定

- **TDD**：先寫失敗的測試，確認紅燈是因為行為還沒做，再實作。測試與實作同一個 task。每一列驗收的測試，另把 sd §測試 括號裡寫的地方弄壞一次，確認它會失敗，再改回來
- **編號**：寫在測試說明的開頭（`[05-03-S<n>]`），主責見 §編號對照
- **兩輪**：同一組測試跑 `cd backend && uv run pytest <檔案>` 與 `cd backend && TEST_DATABASE_URL=postgresql+asyncpg://... uv run pytest <檔案>`（本機 `docker run postgres:16`），PostgreSQL 那一輪 0 skipped
- **後端檢查**：`cd backend && uv run ruff check . && uv run ruff format --check . && uv run mypy --strict app tests/support && uv run lint-imports && uv run pytest -m lint -p no:xdist tests/lint && uv run pytest tests/unit/test_size_limits.py`
- **契約核對**：`pnpm api:sync` 之後，`git diff --exit-code -- backend/openapi.json docs/diagrams/architecture/api.openapi.json frontend/src/api/generated` 沒有輸出，和 `api-contract.md` 的「本次無 API 變更」一致
- **測試資料**：都是編造的，帶 `CANARY-` 記號
- **停下來回報**：試做失敗、量測超過上限、或需要改 sd 沒寫的檔案時停下，不自己換做法；不用 `git stash`
- 程式、註解與識別字是英文；常駐文件只寫現況，依據寫在決策紀錄

## 1. 核對與試做

- [x] 1.1 開工那天：#774、#778 都已合併，把 `origin/main` 併入本分支；`uv run alembic heads` 只有一個，記下它的識別碼給 2.1。逐條比對 `specs/` 裡每一條 MODIFIED 和當天主規格的全文：`dataset-version`「後繼版本是自己的完整快照」以 #778 合併之後的全文重寫，保留它的「整欄的紀錄」文字與情境，只加本單改的那兩處；其他四個 capability 有差異的也補齊；`backend-code-boundaries` 的條數依 `backend/pyproject.toml` 當天的實際條數加二。驗證：`pnpm exec openspec validate unpublished-version-removal --strict` 通過，每一條和主規格的差異只剩本單要改的 [@backend-developer]
  - 結果（2026-12-24）：唯一的 head 是 `d8b4f6a21c95`；要補的只有「後繼版本是自己的完整快照」一條；跨模組的放行現在是 11 條，加二是 13 條。#1338、#1280 還沒進 `main`，先併它們的 `612435f3a`
- [x] 1.2 在正式映像（`backend/Dockerfile` 的 runtime）裡印出 SQLite 的版本，並在裡面以 sd §SQLite 怎麼放進新的狀態 的六個步驟試一次升、降、再升。驗證：貼出版本與輸出；`integrity_check` 是 `ok`，降版後的定義和升版前相同（D6） [@backend-developer]
  - 結果（2026-12-24，`label-suite-backend` 映像，SQLite 3.46.1、WAL，試作的 Alembic 變更檔，底下有三個已定版的版本、批次、項目、任務與已關閉的週期）：升、降、再升都成功，每一步 `integrity_check` 是 `ok`、`foreign_key_check` 沒有列；降版後的定義與每一列和升版前相同
  - 在最後一步之後故意失敗：整個退回，定義與每一列不變，`writable_schema` 是關的
  - 另一條連線在升版期間開著讀取：快照裡照舊讀得到，之後看得到新的欄位；升版前就開著的連線之後照新的規則走，符合四個條件的放行，還綁著或只剩已關閉週期的拒絕
  - 有一個「內容已刪除」時降版被拒絕，什麼都沒有變
- [x] 1.3 在 PostgreSQL 16 上以 sd 的 SQL 試一次降版：底下有兩個已定版的版本、批次、項目、任務與週期；另試有「內容已刪除」時拒絕。驗證：貼出輸出，降版後的欄位、限制、函式與每一列和升版前相同（D 的風險「PostgreSQL 的降版還沒試過」） [@backend-developer]
  - 結果（2026-12-24，PostgreSQL 16.16，同一份試作與同樣的資料）：升、降、再升都成功；降版後的欄位、限制、函式、觸發器、索引與每一列和升版前相同；有「內容已刪除」時以 `refused: 1 version(s) lost their content` 拒絕，什麼都沒有變
- [x] 1.4 在 PostgreSQL 16 上量刪除一個 200,000 筆、約 400 MB 的版本，`task_run_item` 有 100,000 列而且已有新的索引；量三次取最高。驗證：貼出三個數字，不超過 60 秒（D7） [@backend-developer]
  - 結果（2026-12-24，PostgreSQL 16.16，開發機，負載約 9 到 13）：三個各 200,000 筆、可公開的內容 380 MB 的版本，`task_run_item` 有 100,000 列與新的索引：11.0、12.8、11.0 秒，最高 12.8 秒。只量資料庫的部分，不含刪檔案、稽核與再數一次

## 2. 結構與資料庫的保護

- [x] 2.1 新的 migration `backend/alembic/versions/<日期>_<識別碼>_allow_deleted_dataset_versions.py`（`down_revision` 用 1.1 記下的 head）與 `DS/models/versions.py`、`DS/value_sets.py`、`TK/models/run_items.py`：兩欄、狀態、兩條 CHECK、`digest_salt` 可空、索引，步驟照 sd §資料模型異動；docstring 寫影響的列數、可以重跑、怎麼回復、與重建 `task` 或 `task_run_cycle` 的人要先拿掉再加回保護。同一個 task 讓 `DS/repository/imports.py` 的 `add_draft` 收匯入的人，`DS/service/importing.py` 與 `DS/service/drafts.py` 傳 `ImportContext.account_id`；直接寫版本列的測試輔助補上這一欄。測試：新的 `BT/integration/test_dataset_version_removal_migration.py`（「有資料時可以升、降、再升」的結構、列與外鍵、「補上匯入的人」「結構不是預期的樣子時不改動」「狀態與欄位不合的版本寫不進去」），`BT/unit/test_check_constraints_match_migrations.py`，`BT/integration/dataset/test_drafts.py` 與 `test_importing.py` 各加匯入的人；既有各降版測試的步數與目標一起改，降到 #774 之前先用它的 `empty_history`。驗證：兩輪通過；`uv run alembic heads` 只有一個；`BT/integration/test_migrations.py` 與所有 `*_migration.py` 通過 [@backend-developer]
- [x] 2.2 同一個 migration 換上兩種資料庫的保護（sd §狀態與資料庫的保護，四個條件由資料庫自己查）。測試：新的 `BT/integration/dataset/test_content_deleted_protection.py`（「資料庫只放行符合條件的刪除」「不改狀態就不能刪底下的東西」「內容已刪除之後不能再改」，每一種各一例，含 `TRUNCATE` 與取代寫入）、新的 `BT/integration/dataset/test_content_deleted_races.py`（只有 PostgreSQL：「正要用到它時不刪」），既有的 `test_sealed_immutable.py`、`test_sealed_races.py`、`test_sealed_truncate.py` 維持通過；`BT/integration/test_dataset_version_removal_migration.py` 加「有內容已刪除的版本時拒絕降版」與「有資料時可以升、降、再升」的保護在每一步之後都有效。驗證：兩輪通過；逐一拿掉四個條件，各有一例失敗 [@backend-developer]
- [x] 2.3 依實作校正 `AR/data-table-dictionary.mdx` 與 `AR/database-schema.er.json`：這幾欄、狀態、保護與索引標為已落地並寫上 revision，兩份的決策紀錄列改成已落地；`task_item_search_text` 的外鍵寫明是刪除內容時唯一靠連帶刪除的一處與理由（clarification P12）。驗證：`pnpm check:er`、`pnpm check:specs`、`pnpm exec prettier --check` 這兩個檔案通過 [@backend-developer]
- [x] 2.4 群組檢查：「後端檢查」通過，`BT/integration/dataset` 與 `BT/integration/task` 的 `test_task_create_dataset*.py`、`test_task_dataset*.py` 兩輪通過，「契約核對」零差異 [@backend-developer]

## 3. 刪除一個版本

- [x] 3.1 選版本與刪內容：新的 `DS/service/replaced_versions.py`、`DS/repository/replaced_versions.py`、`TK/repository/dataset_usage.py`、`TK/service/dataset_removal.py` 的 `remove`（sd §哪些版本、§先後與失敗 的九步）；`DS/repository/private_items.py` 加 `PrivateItemEraser`；檔案參照與「扣掉別的版本還在用的」由 `DS/service/drafts.py`、`DS/repository/drafts.py` 抽成共用；`backend/app/core/audit_registry.py` 加 `dataset_version.content_deleted`；`backend/pyproject.toml` 加 `dataset_removal` 那一條 `ignore_imports`，註解含 `#1295` 與 `D12`。測試：新的 `BT/integration/task/test_replaced_version_removal.py`，先換檔、再直接呼叫 `remove`：`test_an_unused_version_loses_its_content`（S72）、`test_only_the_version_a_round_used_stays`（S73）、`test_a_file_the_new_version_uses_stays`（S75）、`test_only_the_record_of_the_version_stays`（S76）、`test_the_old_task_settings_stay`（S78：第一次存的設定連同標籤與欄位名稱不變，沒有端點的回應帶著它們；刪除動到 `task_config_version` 就失敗）、`test_no_search_text_of_the_version_is_left`（發布備妥之後被拒絕、再換檔；SQLite 確認外鍵是開著的；另一則：有搜尋文字不會讓版本留著），以及 `test_a_version_that_misses_a_condition_stays`（「少一個條件就不刪」的每一種）、`test_an_archived_task_changes_nothing`、`test_the_audit_record_holds_the_version_number_only`；`BT/unit/test_audit_registry.py`、`BT/unit/test_module_independence_exemption.py`。驗證：兩輪通過，五列驗收各弄壞一次會失敗 [@backend-developer]
- [x] 3.2 失敗整個退回：新的 `BT/integration/task/test_replaced_version_removal_failures.py`：每一個寫入點與 commit 各失敗一次、第二個檔案刪不掉、`test_a_forgotten_row_undoes_the_removal` 分別漏刪三種列；每一次之後版本仍是已定版、資料都在，再做一次就完成，稽核只有一筆。驗證：兩輪通過；拿掉「再數一次」那一步，漏刪的測試失敗 [@backend-developer]
- [x] 3.3 同時發生：新的 `BT/integration/task/test_replaced_version_removal_races.py`：「同時刪除兩次」「連續換檔時共用的檔案不會多刪或漏刪」「刪除與發布同時」。驗證：兩輪通過；拿掉資料集的鎖，至少一則失敗 [@backend-developer]
- [x] 3.4 改寫和新規則相反的既有斷言：`BT/integration/dataset/test_discarding.py`（「被引用時不得刪除」「版本下架在定案前不得刪除」改用還綁著與有回合用過的版本，S42、S45）、`BT/integration/dataset/test_drafts.py`（S40：第 1 版有回合用過，直接呼叫 `remove` 之後仍相同）、`BT/integration/task/test_task_dataset_update.py`（S67）。驗證：兩輪通過 [@backend-developer]
- [x] 3.5 群組檢查：「後端檢查」通過，`BT/integration/dataset` 與 `BT/integration/task/test_*dataset*.py`、`test_replaced_version_*.py` 兩輪通過，「契約核對」零差異 [@backend-developer]

## 4. 換檔之後送出，與每日清理

- [x] 4.1 背景工作與送出：`TK/tasks.py` 加 `remove_replaced_dataset`，`TK/service/dataset_removal.py` 加 `DatasetRemovalSender`，`TK/service/dataset_update.py` 在 commit 之後、檔案留下之後送出；第一次補上資料集時不送。執行紀錄的格式照 sd §稽核與執行紀錄。測試：S72 改成由換檔送出的訊息執行；`test_replaced_version_removal_failures.py` 加「舊版本刪不掉時換檔照樣成功」（送不出去、執行時失敗）與「換檔失敗時不刪舊版本」；新的 `BT/unit/task/test_dataset_removal.py`（紀錄的固定格式、送出失敗只有一行、訊息只有識別碼）。驗證：兩輪通過；背景工作在行程內執行時換檔仍是 `200` [@backend-developer]
- [x] 4.2 每日清理：`TK/service/dataset_removal.py` 的 `sweep`（從傳入的起點繞一圈、170 秒的預算、有失敗時 `WARNING`）、`TK/tasks.py` 的 `remove_replaced_datasets`（起點隨機）、`backend/app/worker.py` 的 `DAILY_JOBS`。測試：新的 `BT/integration/task/test_replaced_version_sweep.py`：`test_the_daily_run_removes_what_was_left`（S74，兩個參數：刪檔案失敗過的、這條規則之前換掉的）、「每日清理不碰其他版本」「一直失敗的版本不擋住別人」「沒有東西要刪」；`BT/unit/task/test_dataset_removal.py` 加時間預算、繞一圈時每個版本至多一次、一個失敗接著做下一個；`BT/unit/test_worker_assembly.py`。驗證：兩輪通過；S74 從 `DAILY_JOBS` 找到工作來執行，拿掉登記就失敗；`BT/integration/dataset/test_drafts.py`（S40）與 `test_discarding.py`（S42）在 3.4 的 `remove` 之外再加跑 `remove_replaced_datasets`，版本與檔案仍不變；`uv run python -m app.scripts.run_daily_jobs --job remove_replaced_datasets` 結束碼 0 [@backend-developer]
- [x] 4.3 依實作校正 `AR/backend-modules.mdx` 的 §dataset（換掉而且沒有用過的版本）、§03-03 換資料集（成功之後刪掉舊版本）與 §每日排程，拿掉這幾處的「規劃中」。驗證：`pnpm check:specs` 與 prettier 通過，文件裡的檔案路徑都存在 [@backend-developer]
- [x] 4.4 群組檢查：「後端檢查」通過，`BT/integration/task`、`BT/integration/dataset` 與 `BT/unit` 兩輪通過，「契約核對」零差異 [@backend-developer]

## 5. 讀取

- [x] 5.1 讀完再確認：新的 `DS/service/whole_version.py`，`DS/errors.py` 加 `DatasetVersionGoneError`，sd §哪些讀取函式要包 的十個函式都包起來，不包的名單連同理由寫在 `whole_version.py` 的 `READS_FROZEN_VERSIONS`（`public_values`、`iter_public_values`、`from_public_values`、`is_public_in_every_record`、#778 的 `version_column_facts`）。測試：新的 `BT/lint/test_dataset_version_readers.py`；`BT/integration/task/test_deleted_version_refused.py` 的 `test_a_deleted_version_cannot_be_read`（「內容已刪除的版本讀不到」，含計分的讀取，S46 的補充）。驗證：兩輪通過；加一個兩邊名單都沒有的讀取函式，lint 測試失敗 [@backend-developer]
- [x] 5.2 換了就重讀，儲存與試算照既有的 `409`：新的 `TK/service/dataset_rereading.py`；`TK/service/` 的 `dataset_reading`、`dataset_lineage`、`dataset_sources`（`BoundDatasetSource.binding`）、`task_create`、`dataset_import_plan`、`settings_update`；`backend/pyproject.toml` 加 `dataset_rereading` 那一條放行。測試：新的 `BT/integration/task/test_task_dataset_reading_races.py`，以 `BT/support/pause.py` 停在讀取中間：`test_the_label_preview_reads_the_new_version`、`test_editing_reads_the_new_version`、`test_the_lineage_reads_the_new_version`、概覽與設定的總筆數、建立任務的重送、四種儲存與試算的 `409`；`BT/unit/test_module_independence_exemption.py`。驗證：兩輪通過；拿掉 `whole_version` 或重讀，各有測試失敗；同一個版本連續兩次不見時丟出錯誤，不會一直重讀 [@backend-developer]
- [x] 5.3 `BT/integration/task/test_deleted_version_refused.py::test_a_deleted_version_can_neither_be_bound_nor_published`（S41 的 (2)）：直接準備內容已刪除的版本，綁定更新 0 列、發布是 `400 TASK_PUBLICATION_INVALID` 而且 `errors` 有 `dataset_not_ready`；另試以它開後繼版本與再定版。草稿那一種留在 `test_bound_dataset_source.py`。驗證：兩輪通過；把綁定或發布任一處的條件放寬成「不是草稿」就失敗 [@backend-developer]
- [x] 5.4 發布的備妥（D5；clarification P11）：`TK/service/search_texts.py` 的 `fill` 包在 `whole_version` 裡，`until_prepared` 把 `DatasetVersionGoneError` 當成設定改過。測試：新的 `BT/integration/task/test_publication_version_races.py`，以 `BT/support/pause.py` 停在備妥的讀取中間與寫入之前，另一位專案負責人換檔而且舊版本刪除：發布的回答是既有的版本衝突或照新版本發布，不是 `5xx`；每一次都換檔時，試完既有的次數回 `409`；`fill_search_texts` 指令補回合凍結的版本時，同一個任務退回草稿、換兩次檔並刪除中間那個版本，指令照樣補完。先看過紅燈。驗證：兩輪通過；拿掉 `whole_version` 就失敗（等 5.1） [@backend-developer]
- [x] 5.5 依實作校正 `AR/backend-modules.mdx` 的「讀完再確認」與「讀到一半被換掉」，拿掉剩下的「規劃中」，決策紀錄列改成已落地。驗證：`pnpm check:specs` 與 prettier 通過；`git grep -n "規劃中" -- docs/diagrams/architecture/backend-modules.mdx` 沒有本單的項目 [@backend-developer]
- [x] 5.6 群組檢查：「後端檢查」通過，`BT/integration/task`、`BT/integration/dataset` 兩輪通過，「契約核對」零差異 [@backend-developer]

## 6. 洩漏、量測與登記

- [x] 6.1 新的 `BT/integration/task/test_replaced_version_leaks.py`（`test_dataset_leak_scan.py` 已到 400 行上限），有刪除成功、刪檔案失敗、每日補刪三段，掃執行紀錄、稽核、背景訊息、暫存目錄、每一張表與上傳目錄，並以標記員、審核員、專案負責人各呼叫契約的每一個操作：「刪除舊版本的紀錄沒有內容」「刪除之後平台上找不到舊版本的內容」「沒有刪除的入口」；`BT/integration/task/test_task_dataset_update_leaks.py` 的稽核筆數改成定版一筆、刪除另一筆。驗證：兩輪通過；先讓失敗的紀錄多印一次檔名，測試要抓到 [@backend-developer]
- [x] 6.2 以真的程式量刪除：`scripts/measure-dataset-import.mjs` 加一種 `removal`（2 顆 CPU、1 GB 的背景工作，200,000 筆、接近 400 MB、已有 100,000 筆回合項目，被刪的版本另有 200,000 則搜尋文字），`scripts/tests/measure-dataset-import.test.mjs` 先加超過上限要失敗的判斷。驗證：`node --test scripts/tests/measure-dataset-import.test.mjs` 通過；兩種編排各跑一次結束碼 0，Lite 層不超過 50 秒、正式層不超過 60 秒，期間的讀取都是 `200`，數字留給 `acceptance.md` [@backend-developer]
- [ ] 6.3 `critical-coverage.json` 的「答案隔離」加四個檔案（D9）。`scenario-ledger.json` 拿掉 S40、S41、S42、S72 到 S76、S78 九列。驗證：以兩輪的覆蓋率跑 `scripts/check-critical-coverage.mjs`，這一項分支達 90%；`pnpm check:scenarios --page 05-03` 這九個編號都有測試，沒有 `EXEMPT_WITH_TESTS`、`UNMATCHED` 或 `MALFORMED`（留著：由主 session 在合併前以 pull request 的 CI 確認） [@backend-developer]
- [x] 6.4 `CHANGELOG.md`（英文）：換檔會刪掉沒有用過的舊版本；升級前先備份資料庫與上傳檔案；升級後第一次每日清理會刪掉以前留下來的，不能復原；刪掉第一個版本之後不能降版；備份與資料庫檔案騰出來的空間（sd §資料庫檔案裡騰出來的空間）。同時改掉既有那一句「deletes no earlier version, so the disk only fills up」。驗證：五件事都在，`git grep -n "deletes no earlier version" -- CHANGELOG.md` 沒有輸出，prettier 通過 [@backend-developer]
- [x] 6.5 群組檢查：「後端檢查」通過，`pnpm test:scripts` 通過，「契約核對」零差異 [@backend-developer]

## 7. 整體檢查

- [ ] 7.1 併入最新的 `origin/main`（實際併入 `origin/feat/export-files`，內含 `main`、#1327 與 #769；完整的兩輪交給 CI），再依序執行並回報摘要：`uv run alembic heads` 只有一個；後端兩輪全部；「後端檢查」；「契約核對」；`pnpm check:specs`、`pnpm check:er`、`pnpm test:scripts`、`pnpm format:check`；`pnpm exec openspec validate unpublished-version-removal --strict`；再比對一次 `backend-code-boundaries` 的條數與 `backend/pyproject.toml` 相同；`git diff --name-only origin/main...HEAD` 沒有 `docs/specs/`、`design/`、`frontend/`（留著：由主 session 在合併前以 pull request 的 CI 確認） [@backend-developer]
- [ ] 7.2 `pnpm --filter e2e exec playwright test task-management`：背景工作在行程內執行時，既有的換檔旅程仍通過。驗證：貼出通過的數目，沒有失敗（留著：由主 session 在合併前以 pull request 的 CI 確認） [@backend-developer]

## 編號對照

| 編號          | 主責測試                                                                                                      | 在哪個 task           |
| :------------ | :------------------------------------------------------------------------------------------------------------ | :-------------------- |
| 05-03-S72     | `integration/task/test_replaced_version_removal.py::test_an_unused_version_loses_its_content`                 | 3.1，4.1 接上訊息     |
| 05-03-S73     | `integration/task/test_replaced_version_removal.py::test_only_the_version_a_round_used_stays`                 | 3.1                   |
| 05-03-S74     | `integration/task/test_replaced_version_sweep.py::test_the_daily_run_removes_what_was_left`（兩種）           | 4.2                   |
| 05-03-S75     | `integration/task/test_replaced_version_removal.py::test_a_file_the_new_version_uses_stays`                   | 3.1                   |
| 05-03-S76     | `integration/task/test_replaced_version_removal.py::test_only_the_record_of_the_version_stays`                | 3.1                   |
| 05-03-S78     | `integration/task/test_replaced_version_removal.py::test_the_old_task_settings_stay`                          | 3.1                   |
| 05-03-S41 (2) | `integration/task/test_deleted_version_refused.py::test_a_deleted_version_can_neither_be_bound_nor_published` | 5.3                   |
| 05-03-S40     | `integration/dataset/test_drafts.py`（改寫）                                                                  | 3.4，4.2 接上每日清理 |
| 05-03-S42     | `integration/dataset/test_discarding.py`（改寫）                                                              | 3.4，4.2 接上每日清理 |

## Workflow follow-up

- `acceptance-verifier` 寫 `acceptance.md`，貼上 1.2 到 1.4 與 6.2 的數字。
- `ops` 歸檔時更新 `docs/specs/05-dataset/index.mdx` 的實作進度。
