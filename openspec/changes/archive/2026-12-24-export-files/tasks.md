# Tasks

依據：行為看 `specs/`，做法看 [design.md](./design.md)（下稱 D）與 [system-design.md](./system-design.md)（下稱 sd），端點與訊息看 [api-contract.md](./api-contract.md)（下稱 ac），裁定看 [clarification.md](./clarification.md)。本次沒有前端 task（[ui-design.md](./ui-design.md)）。

**開工條件**：#1147 與 #1199 都已合併，可以開工。

## 順序

只有後端，一位開發者照編號順序做完，不平行。標 `[@dba]` 與 `[@technical-writer]` 的 task 由同一位照那個角色的定義做。一次只有一個人提交，只 `git add` 自己列出的檔案。

第 5、7、9 組完成後各審查一次。

共同約定：

- **TDD**：先寫失敗的測試，確認紅燈是因為行為還沒做，再實作。測試與實作在同一個 task 交付。
- **測試名稱**用 `specs/` 的 Scenario 名稱。**不貼**規格 03-03 的 S278 到 S281、S415 到 S417、S440 到 S447，也不改 `scenario-ledger.json`（clarification P8、R14）。
- **兩輪**：同一組測試跑 `cd backend && uv run pytest <檔案>` 與 `cd backend && TEST_DATABASE_URL=postgresql+asyncpg://... uv run pytest <檔案>`（本機 `docker run postgres:16`）。PostgreSQL 那一輪除了只給 SQLite 的案例，不得有 skipped；並行測試一定要在 PostgreSQL 執行。
- **後端檢查**：`cd backend && uv run ruff check . && uv run ruff format --check . && uv run mypy --strict app tests/support && uv run lint-imports && uv run pytest -m lint -p no:xdist tests/lint && uv run pytest tests/unit/test_size_limits.py`
- **重新產生契約**：`pnpm api:sync`，再逐欄和 ac 核對。
- 不替換本專案的程式；時間、上限、儲存與名額都從建構參數給（sd §怎麼測）。內容一律編造、帶記號。
- 路徑省略：`TK/` 是 `backend/app/modules/task/`，`tests/` 是 `backend/tests/`。
- 每個群組完成、「後端檢查」通過就提交；群組 2 一定是獨立的提交。
- 標「校正」的常駐文件：把「規劃中」改成現況，名稱、路徑與行為照實作，照 `openspec/config.yaml` context 的四條寫法；改完跑 `pnpm check:specs && pnpm exec notecraftapp build docs --rebuild`。

## 1. 併入 `main` 並核對前提

- [x] 1.1 併入最新的 `main`，解掉字典、ER 與常駐文件的衝突；字典的欄數由兩邊相加（只有本單時是 440）。驗證：`pnpm install && pnpm check:er && pnpm check:specs` 通過 [@backend-developer]
- [x] 1.2 核對 sd §儲存「依賴這幾樣」在併入後的 `main` 還是原樣：`UploadListing.list_stale_batches`、`StaleUploadBatchPage`、`MAX_ENTRY_BUDGET`（`backend/app/core/upload_listing.py`），`UploadStorage.delete_batch`（`backend/app/core/upload_storage.py`），`OrphanFileService`、`OrphanFilePolicy`、`OrphanFileOutcome`（`backend/app/modules/dataset/service/orphan_files.py`），`StoredReferenceRepository.object_keys`，`SQLITE_BUSY_TIMEOUT_SECONDS`（`backend/app/core/db.py`），`discard_batch`（`TK/service/task_create_files.py`）；也核對 `UploadStorage.open` 仍把目錄不安全回成查無，`TK/router/guideline_files.py` 的 `GuidelineFileResponse` 還在，`docker-compose.prod.yml` 的 `db` 仍有 `log_error_verbosity=terse`（D17）。再以 `tests/unit/test_size_limits.py` 的 `count_lines` 重數本單會改的檔案：規劃時 `upload_storage.py` 400、`test_task_schema.py` 397、`test_migrations.py` 396，這三個都不加行；`test_audit_registry.py` 369；其他快到 400 的，新案例改放新檔。有不同就先改 sd §儲存 再往下做，影響行為時停下回報。驗證：`cd backend && uv run pytest tests/unit/test_upload_stale_batches.py tests/unit/test_upload_storage.py tests/integration/dataset/test_orphan_files.py` 通過，逐項結果寫進檢查點留言 [@backend-developer]
- [x] 1.3 以 `cd backend && uv run alembic heads` 確認恰好一個 head，把它寫進 sd §資料模型異動 的「起點」與 design §Migration Plan 第 1 步。有兩個 head 就停下回報，不自己寫合併的遷移。驗證：指令的輸出和兩份文件相同 [@dba]

## 2. 清理程式搬到共用層（獨立提交）

- [x] 2.1 新增 `backend/app/core/upload_sweep.py`（`StaleBatchSweeper`、`SweepPolicy`、`SweepOutcome`、`ReferenceReader`），把 `backend/app/modules/dataset/service/orphan_files.py` 的迴圈搬過去；`OrphanFileService`、`OrphanFilePolicy`、`OrphanFileOutcome` 的名稱、參數與結果的形狀不變（D10）。先寫失敗的 `tests/unit/test_upload_sweep.py`：有人用到的留下、上限只算成功的、刪不掉的跳過而後面照刪、時間在每一批之前都看（假的計時器每讀一次往前走：同一頁刪了兩批就到時間，第三批還在而且標明沒做完）、列舉故障計入失敗、`references` 丟例外時那一頁一批都不刪、界線不合法被拒絕。校正 `backend-modules.mdx` §`core/` 各模組 的那一列。驗證：該檔通過；`tests/integration/dataset/test_orphan_files.py` 兩輪通過；`git diff --exit-code -- backend/tests/integration/dataset backend/tests/unit/dataset` 沒有差異；「後端檢查」通過，**單獨提交** [@backend-developer]

## 3. 儲存檢查與稽核登錄

- [x] 3.1 新增 `backend/app/core/upload_health.py` 的 `check_available(root, scope)`，`upload_storage.py` 一行都不改（D8）。先寫失敗的 `tests/unit/test_upload_health.py`：根目錄正常而命名空間或擁有者那一層不在時通過；根目錄不見、不是目錄、是連結、別人可讀，以及中間那兩層不安全時，都是儲存故障而且訊息沒有路徑；前後沒有建立或改變任何檔案。校正 `backend-modules.mdx` §`core/` 各模組 的 `upload_health.py` 那一列。驗證：該檔與 `tests/unit/test_upload_storage.py` 通過，`git diff --exit-code -- backend/app/core/upload_storage.py` 沒有差異 [@backend-developer]
- [x] 3.2 `backend/app/core/audit_registry.py` 加 `task_export.created`、`task_export.downloaded`、`task_export.source_deleted`：`event`、一定帶任務、對象 `task_export`，欄位照 sd §稽核與紀錄檔，都不是個資。先在 `tests/unit/test_audit_registry.py` 寫失敗的案例：三個動作都恰好是 `format`、`row_count`，`row_count` 可以是空值；登錄裡沒有 `task_export.revoked`。驗證：該檔通過 [@backend-developer]

## 4. 兩張表

- [x] 4.1 新增 `TK/export_rules.py`，這一步只放固定值：狀態、格式、匯出類型、任務範圍。新增 `TK/models/exports.py`（`TaskExport` 含 `is_background`、`source_deleted_at`，`TaskExportRun`），由 `TK/models/__init__.py` 匯出；欄位照字典 §八，約束與索引照 sd §資料模型異動 的名稱（D14、D15），CHECK 的值由上面的清單推出。先寫失敗的 `tests/unit/task/test_export_models.py`：欄位與可空照字典、沒有任何存「被撤銷」的欄位、名稱都有而且不重複、不超過 63 個字元。驗證：該檔通過 [@dba]
- [x] 4.2 以 `cd backend && uv run alembic revision -m "add task export tables"` 建立接在 1.3 那個 head 之後的遷移：只建兩張表；有匯出記錄，或儲存的 `task-export` 底下有任何檔案或整批、儲存讀不到時，降級丟出說明（sd §資料模型異動「降級的條件」；R16），寫法照 `a7c3e5190b42` 的 `_stop_when_datasets_exist`。先寫失敗的測試，**新案例都放新檔**：新增 `tests/integration/test_task_export_migration.py`（「升到最新後有兩張匯出表且沒有資料」「沒有匯出時可以還原與再升級」「有匯出記錄時停止降級」「沒有匯出記錄但有沒人用的檔案時停止降級」「儲存讀不到時停止降級」，檔案用真的 `UploadStorage` 做）；`tests/conftest.py` 的 `alembic_config` 給一個空的暫存儲存根目錄，既有的遷移測試不改也通過與 `tests/integration/task/test_task_export_schema.py`（「匯出的表擋下不合法的值」「匯出的表擋下重複與跨任務的引用」「刪掉匯出記錄時納入的回合跟著刪」）；`tests/support/db_comments.py` 的 `LANDED_TABLES` 加兩張表；`tests/unit/test_check_constraints_match_migrations.py` 加兩張表的 CHECK；`test_task_schema.py`、`test_migrations.py` 與釘住 head 的測試只改既有的值，不加行。驗證：以上檔案與 `tests/integration/test_migrations.py`、`tests/unit/test_db_comments.py`、`tests/integration/test_db_comments_postgres.py` 兩輪通過 [@dba]
- [x] 4.3 校正 `data-table-dictionary.mdx` §八、`database-schema.er.json` 與 `data-field-inventory.mdx`：兩張表標「已落地」與 Alembic revision，已落地的張數加 2，約束名稱照實作。驗證：`pnpm check:er && pnpm check:specs && pnpm exec notecraftapp build docs --rebuild` 通過 [@dba]
  - `data-field-inventory.mdx` 已凍結（它的開頭寫明以字典為準），所以沒有改；`notecraftapp build` 沒有在這個 worktree 跑，會污染主倉庫共用的快取，留給合併後的主倉庫

## 5. 保存、重送、被撤銷與來源已刪除

- [x] 5.1 `TK/export_rules.py` 補上純函式：`export_state`、期限、`retention_limit`、逾時、請求摘要、檔名與失敗代碼的規則、`begin` 與 `store` 的輸入檢查。`export_state` 收 `is_revoked`，不自己查。先寫失敗的 `tests/unit/task/test_export_rules.py`：六種狀態與判斷的順序（被撤銷、來源已刪除、到期、處理中、失敗、可下載），兩兩同時成立時取前面的；一小時、30 日與一年的界線（剛好滿算滿）；`retention_limit` 照 sd §一年的界線 的表逐格驗，含今天是 2 月 29 日，另外從 2027 走到 2033 年、每 30 分鐘一步，界線從不倒退；請求摘要除了重試鍵與 `is_background` 以外每一項不同就不同，只有這兩項不同時相同；每一種不合規則的值。驗證：該檔通過 [@backend-developer]
- [x] 5.2 新增 `TK/export_files.py`（`ExportFileStore`），上限與儲存從建構參數給。先寫失敗的 `tests/unit/task/test_export_files.py`：大小與摘要正確、空的區塊略過、剛好等於上限與多 1 個位元組、使用方的例外原樣丟出、寫不進去時檔案已刪；核對時改一個位元組、截短、刪掉是「損壞」；根目錄改名、根目錄別人可讀、檔案沒有讀取權限、讀取時 `EBADF` 是「儲存故障」；開著的檔案在被刪掉之後仍讀得完。驗證：該檔通過 [@backend-developer]
- [x] 5.3 新增 `TK/repository/exports.py`（兩個 repository 共用 SQL 建構函式，加 `export_is_visible(now)`、`export_is_listed(now)`、`export_is_revoked()`，不 commit；超過 400 行時把三個條件放進 `TK/repository/export_conditions.py`）與 `TK/service/exports.py` 的 `begin`；`TK/errors.py` 加 `TaskExportConflictError`，`backend/app/i18n/{en,zh-TW}/messages.json` 加它的訊息（照 ac）。新增測試輔助 `tests/support/task_exports.py`（準備各種狀態的匯出與檔案，含停用、移除、恢復匯出人，以及直接在資料庫封存與解除封存任務；通過 `mypy --strict`）。先寫失敗的 `tests/integration/task/test_task_export_begin.py`：spec「同一次匯出重送得到同一筆」除了「兩個相同的開始同時到」以外的 Scenario、「哪些匯出要列出來」、「拿別的權限開始匯出」「開始時的資料不合規則」「條件快照原樣保存」、逾時還沒清理時以同一個重試鍵再開始，以及 `export_is_visible` 在一年界線與 2 月 29 日當天的結果；新檔 `tests/integration/task/test_task_export_revoked.py`：`export_is_revoked()` 對已封存、匯出人啟用、停用、移除、只剩審核員、仍在邀請中、重新加入、平台帳號停用與刪除，各得到對的真假，查詢只有一句。驗證：該檔兩輪通過 [@backend-developer]
- [x] 5.4 `TK/service/exports.py` 加 `store`、`fail`（D2、D3、D16）。先寫失敗的 `tests/integration/task/test_task_export_store.py`：spec「檔案存好才標成可下載」前三個、「已經可下載的不能再改」「存檔時的資料不合規則」「失敗代碼不合規則」「剛好等於上限與多一個位元組」（用小的上限）、「逾時之後才存好」「逾時還沒清理的都當成失敗」的存檔與回報失敗、「不存在的識別碼」的存檔與回報失敗、「行為人不是當初請求的人」、匯出成功的稽核、「還沒做完就被撤銷」的存檔結果（`ExportResult.is_revoked`，在收尾的交易裡讀）；`tests/integration/task/test_task_export_store_failures.py`：「存檔失敗立刻算失敗」的四個 Scenario 與「匯出成功或停止下載的稽核失敗」的前半。驗證：兩檔兩輪通過 [@backend-developer]
- [x] 5.5 新增 `TK/service/export_worker.py`（`load`、`store`、`fail`），步驟和 5.4 相同，共用的判斷不寫兩份。先寫失敗的 `tests/integration/task/test_task_export_worker.py`：用 `WorkerDatabase` 走過成功、`too_large`、`store_failed`、使用方的例外、已收尾的回原本結果、`is_revoked` 的真與假；`load` 對已收尾與逾時還沒清理的回空，識別碼不存在時丟 `ValueError`；行為人不是請求人時拒絕。驗證：該檔兩輪通過 [@backend-developer]
- [x] 5.6 `TK/service/exports.py` 加 `stop_source_deleted`。先寫失敗的 `tests/integration/task/test_task_export_source_deleted.py`：「重複停止不改變第一次」、處理中停止之後照常存好、三種稽核裡來源已刪除的那一種（含 `row_count` 空值與系統身分）、「匯出成功或停止下載的稽核失敗」的後半。驗證：該檔兩輪通過 [@backend-developer]
- [x] 5.7 新增 `tests/integration/task/test_task_export_races.py`，照 `tests/support/task_lock.py` 的 `until_one_waits`：「兩個相同的開始同時到」「兩邊同時替同一筆存檔」「存檔收尾和逾時清理同時發生」（逾時那一側先用 repository 的條件式更新）。SQLite 照順序各跑一次。暫時拿掉狀態條件跑一次，確認測試會轉紅再還原。驗證：該檔兩輪通過，PostgreSQL 0 skipped [@backend-developer]

## 6. 下載

- [x] 6.1 新增 `TK/router/file_response.py`（`PrivateFileResponse`），由 `TK/router/guideline_files.py` 的 `GuidelineFileResponse` 抽出送檔案與關檔的部分；一塊的大小由使用方給，說明檔案維持 64 KB，匯出 256 KB。先寫失敗的 `tests/unit/task/test_file_response.py`：標頭照 ac、送完、中途出錯與對方離開時都關掉檔案。驗證：該檔通過；`tests/integration/task/test_task_guideline_attachment.py`、`test_annotation_guideline_files.py` 不改也兩輪通過 [@backend-developer]
- [x] 6.2 新增 `TK/service/export_download.py`（`TaskExportDownloadService.open`，收 `authorize_again`、`still_wanted` 與核對名額，不碰 HTTP，也不自己建名額；D6、D7）；`TK/errors.py` 與兩份 `messages.json` 補其餘七個 `TASK_EXPORT_*`（連同 5.3 的共八個），失敗代碼是 `too_large` 時用 `TASK_EXPORT_TOO_LARGE`（D20）。先寫失敗的 `tests/integration/task/test_task_export_download_service.py`，以固定的 `Clock` 驗：一小時、30 日、一年、閏日匯出、今天是閏日、閏日隔天、沒有匯出時間的界線；「核對途中被撤銷或到期」三種；「同時符合好幾種原因」；`authorize_again` 在鎖住之後、任何 `409` 之前被呼叫，它丟的錯誤原樣往外、關掉檔案、不寫稽核，檔案損壞時也一樣；`still_wanted` 回否時不核對、不寫稽核。驗證：該檔兩輪通過 [@backend-developer]
- [x] 6.3 新增 `TK/router/exports.py` 的 `getTaskExportFile` 與依賴 `export_access`（這一步只照原樣呼叫 `require_permission(DATASET_EXPORT, task_id_param="taskId")`，端點與 `authorize_again` 都用它；例外在 6.4）並在 `TK/router/__init__.py` 掛上；`backend/app/main.py` 的 `create_app` 建一個 `CapacityLimiter(2)`，放在 `app.state.export_verification_limiter`，由依賴工廠交給 service。先在 `tests/unit/test_main.py` 寫失敗的案例：兩個請求拿到同一個名額物件，兩個 app 各有一個。再寫失敗的測試：`tests/integration/task/test_task_export_download.py`（原檔、標頭、`Range` 與 query 不影響、每一種 `409` 與判斷順序、兩種語言、再按不延長、四種找不到、檔案放回來、收到一半被清掉的位元組不變；「匯出人不再是專案負責人」「匯出人恢復之後又能下載」「匯出人的平台帳號被停用或刪除」）；`tests/integration/task/test_task_export_storage_faults.py`（「儲存故障不當成檔案損壞」兩個 Scenario）；`tests/integration/task/test_task_export_download_audit.py`（三種動作裡下載的那一種、被拒絕沒有稽核、第一個位元組之前失敗）。驗證：`tests/unit/test_main.py` 通過，三檔兩輪通過 [@backend-developer]
- [x] 6.4 已封存任務的拒絕原因（D19；sd §已封存任務的拒絕原因）。先寫失敗的 `tests/integration/task/test_task_export_archived.py`，封存直接寫進資料庫：
  - 「已封存任務的其他人都是同一個找不到」**先寫、先通過**：每一個人先對不存在的任務下載，再對封存的任務下載，比對狀態碼、全部標頭的名稱與值、body 的位元組，只先換掉追蹤編號與時間；兩種語言各一次。這一則從頭到尾不得轉紅
  - 「已封存任務的專案負責人」每一種狀態、兩種語言；「已封存任務的專案負責人沒有匯出權限」「已封存任務的專案負責人看不到的匯出」，權限（開、關、缺格）和匯出（屬於這個任務、不存在、屬於別的任務）的每一種組合；「封存只影響下載的拒絕原因」；「封存解除之後又能下載」；`permission-authorization`「封存任務下載匯出檔的例外不放行」
  - 沒有封存的任務不多查一句；`401`、`403` 原樣，不走這條路
  - 再實作：`TK/service/export_download.py` 的 `archived_refusal`、`TK/repository/exports.py` 的 `archived_task_roles`，`export_access` 只在得到 `NotFoundError` 時才問，回空就丟回原本那個例外；順序是專案負責人、匯出權限、那一筆看不看得到。`backend/app/core/` 與共用的授權一行都不改
  - 驗證：該檔兩輪通過；暫時拿掉「是專案負責人」的條件，第一則要轉紅；暫時把權限移到匯出之後才看，沒有匯出權限的那一則要轉紅；都還原；`git diff --exit-code -- backend/app/core/authz.py` 沒有差異；既有的授權測試不改也通過；「後端檢查」 [@backend-developer]
- [x] 6.5 新增 `tests/integration/task/test_task_export_authz.py`，走真的登入與矩陣，涵蓋 ac §角色 × 狀態 × 結果 除了已封存以外的授權各列與 `200`：沒有登入、登入失效、帳號停用、系統管理員、別的任務的負責人、停用與移除的負責人、審核員、標記員（矩陣存成開也一樣）、「匯出資料」關掉再打開、矩陣沒有那一列（`403`）、不是當初匯出的人、兼任標記員的負責人；每一種都配可下載、處理中、失敗、到期、被撤銷、來源已刪除、檔案不見、不存在。`404` 之間、`403` 之間逐字比對。先在授權依賴暫時拿掉時確認轉紅。驗證：該檔兩輪通過 [@backend-developer]
- [x] 6.6 下載的紀錄照 sd §稽核與紀錄檔。先寫失敗的 `tests/integration/task/test_task_export_logs.py`：「被拒絕的下載的紀錄」「格式不對的識別碼不進紀錄」，損壞與儲存故障各恰好一筆 `ERROR`、沒有存取紀錄；一開始就沒有權限、排隊時才失去權限的，只有存取紀錄。驗證：該檔兩輪通過 [@backend-developer]
- [x] 6.7 新增三個測試檔，都等 6.4：
  - `tests/integration/task/test_task_export_download_races.py`：「下載和封存同時發生」與「下載和來源已刪除同時發生」各兩種先後。封存用另一條連線：(1) 在下載核對時提交；(2) 先寫入不提交，等下載交付完才提交，證明下載不等它。`500` 一次都不得出現。來源已刪除在 PostgreSQL 用 `until_one_waits`；SQLite 只有一個寫入者，照順序各跑一次
  - `tests/integration/task/test_task_export_download_server.py`：在測試的行程裡起真的 uvicorn，測試直接拿住 `app.state.export_verification_limiter` 的兩個名額，不換掉它。「第三個下載等前面的核對完」；「排隊中離開的請求」讓兩個下載排隊、切斷前面那個，再放開名額。「大檔不佔用等量的記憶體」用 `tests/integration/uvicorn_process.py` 起獨立的行程，檔案 200 MB
  - `tests/integration/task/test_task_export_access_lost.py`：拿住兩個名額讓下載排隊，登入失效、帳號停用、成員停用、成員移除、「匯出資料」關掉各一次，再放開；核對時的那一半，用開檔後停住的 `UploadStorage` 子類別（從 `ExportFileStore` 的建構參數給）。每一種再配檔案不見、被改過、到期、被撤銷：都是 `401`／`404`／`403`，逐字相同、沒有稽核、沒有交付。「排隊時任務被封存」：啟用中的負責人是 `409`、同時「匯出資料」也關掉的是 `403`、同時被移除的是 `404`。另驗「稽核用重新檢查後的身分」。先暫時拿掉重做授權，確認轉紅再還原
  - 驗證：三檔兩輪通過，後兩檔連跑 5 次都通過 [@backend-developer]
- [x] 6.8 校正 `endpoint-authorization.mdx`、`error-codes.mdx`（併入 §task）與 `backend-modules.mdx` 的下載部分；已封存那一列要寫出沒有匯出權限是 `403`，方法名稱改成 `archived_refusal`。驗證：docs 的檢查通過，內容和 ac 一致 [@backend-developer]
- [x] 6.9 重新產生 `backend/openapi.json`、`docs/diagrams/architecture/api.openapi.json` 與 `frontend/src/api/generated/`，確認和 ac 一致：只多 `getTaskExportFile`，`200` 是 `string`／`binary`，`409` 有寫，沒有撤銷、清理或開始的端點。驗證：`pnpm api:sync` 之後只有這三處有差異；`cd backend && uv run pytest tests/unit/test_openapi.py tests/unit/test_openapi_tags.py tests/integration/test_exported_document.py`；`pnpm --filter frontend lint && pnpm --filter frontend typecheck && pnpm --filter frontend test && pnpm --filter frontend build` [@backend-developer]

## 7. 每日清理

- [x] 7.1 新增 `TK/service/export_cleanup.py`（`TaskExportCleanupService`，上限與時間預算從建構參數給）。先寫失敗的 `tests/integration/task/test_task_export_cleanup.py`：「每日清掉到期的檔案與滿一年的記錄」（含重跑，被撤銷的檔案還在）、「刪檔之後中斷」「清掉中斷留下的檔案」「兩個清理同時跑」。驗證：該檔兩輪通過 [@backend-developer]
- [x] 7.2 補上做不完與故障的處理（D9）。先寫失敗的 `tests/integration/task/test_task_export_cleanup_limits.py`：「清理做不完或刪不掉時隔天繼續」的五個 Scenario，以及「清理的紀錄只有計數」；時間用每讀一次往前走的假計時器，到期的檔案與沒有記錄用到的整批各驗一次在同一頁中間停下。驗證：該檔兩輪通過 [@backend-developer]
- [x] 7.3 `TK/tasks.py` 加 `clean_up_task_exports`，`backend/app/worker.py` 的 `DAILY_JOBS` 加一列。先更新並看到失敗：`tests/unit/test_worker_assembly.py`、`tests/unit/test_run_daily_jobs.py`、`tests/unit/test_scheduler_jobs.py` 的名單；新增 `tests/integration/task/test_task_export_daily_job.py`：以指令只觸發這一支、資料庫錯誤時記為失敗，以及下載收到一半時真的跑清理。校正 `backend-modules.mdx` §每日排程 與 §匯出檔的保存與下載 的其餘部分。驗證：以上兩輪通過，docs 的檢查通過 [@backend-developer]

## 8. 不外流與設定驅動

- [x] 8.1 不外流的三級（D17）。有外流就在這個 task 修：
  - 新增 `tests/integration/task/test_task_export_isolation.py`：「標記員取不到匯出內容」「記號只出現在成功的檔案裡」（含帳號代號、姓名與 Email）「應用程式不寫儲存位置、摘要與檔名」。先故意把物件鍵、再把條件快照寫進一行紀錄，確認兩邊各自轉紅再還原。兩輪通過
  - 新增 `tests/integration/task/test_task_export_database_log.py`（「背景工作收尾出錯時資料庫的紀錄」「背景工作寫稽核出錯時資料庫的紀錄」）：甲的匯出，讓標成可下載的那一句先因為別的連線拿著鎖而逾時，再因為測試加的 CHECK 而失敗；乙的匯出，用測試的觸發器擋下寫稽核的那一句。甲、乙的帳號代號、姓名、Email 與各個記號都用固定的字串。案例本身斷言三筆都是失敗 `store_failed`，應用程式的紀錄沒有甲、乙的帳號代號。SQLite 略過
  - 資料庫自己的紀錄：另起一個 `docker run -d --name export-log-769 -e POSTGRES_PASSWORD=… -p … postgres:16 -c log_error_verbosity=terse -c log_parameter_max_length=0`，以 `TEST_DATABASE_URL` 指向它只跑上面那一檔；`docker logs export-log-769 2>&1` 找得到失敗的 `UPDATE task_export` 與 `INSERT INTO audit_events`（證明兩種都真的有記到），找不到條件快照、內容、姓名與 Email 的固定字串，也找不到甲的帳號代號；乙的可以有。pytest 讀不到容器的紀錄，所以這一步不在 CI，指令與輸出寫進檢查點留言，驗收時重跑一次。結束只移除這個容器 [@backend-developer]
- [x] 8.2 新增 `tests/integration/task/test_task_export_any_output_type.py`（「虛構的輸出類型走完全程」）與 `tests/unit/task/test_export_boundaries.py`：讀匯出相關檔案的 import，不得有輸出類型、任務設定與標記的模組，也不得比較 `export_format` 的值（`export_rules.py` 的固定值清單除外）。先暫時加一個違規的 import 確認轉紅。驗證：前者兩輪、後者一輪通過 [@backend-developer]

## 9. 部署文件

- [x] 9.1 `docs/development/architecture.mdx` §部署與維運 加一列：匯出檔放在 uploads volume、不在正式層的備份裡，還原後下載會得到「檔案驗證未通過」，把檔案放回去就能下載；空間要留 30 日內全部匯出檔的大小，單檔最多 1 GB；忘了掛 volume 時也是同一句；外部的 PostgreSQL 要照 #1199 設 `log_error_verbosity=terse`，否則匯出出錯時請求人與條件會進它的紀錄（D17）；回滾照 design §Migration Plan 的四步；有匯出記錄時降級會停下，要留在現在這一版，清掉記錄與檔案、用現在的映像降級之後才換程式。驗證：`pnpm check:specs && pnpm exec notecraftapp build docs --rebuild` 通過，內容和 design §Risks 一致 [@technical-writer]
- [x] 9.2 `docs/development/workflow/local-development.mdx` §用 Docker Compose 起整套 與 §每日工作：寫明 `clean_up_task_exports`、怎麼只觸發這一支、`exportCleanup` 那一行每一項是什麼、刪不掉時看哪一行。驗證：文件裡的指令照著跑得出文件寫的那一行；docs 的檢查通過 [@technical-writer]

## 10. 量測與總檢查

- [x] 10.1 在兩種 compose 各量一次接近 1 GB 的下載，步驟照 sd §接近 1 GB 的驗收。Lite 用 `docker compose -p label-suite-769 …`，正式層用 `docker compose -p label-suite-769-prod -f docker-compose.prod.yml …`；兩份編排用同一個網段，**一次只起一套**，也先確認維護者沒有在跑自己的那一套。每一套：背景工作存好剛好 1,073,741,824 個位元組的檔案、多 1 個位元組的是 `too_large` 而且沒有檔案、經 Nginx 收完並比對 SHA-256、改成滿 30 日後觸發清理再下載。量測的腳本全文、第一個位元組、全部時間、清理時間與 worker、backend 的記憶體高點寫進 sd §接近 1 GB 的驗收，並改掉 §量測 的「沒有量」。結束只用 `down -v` 清掉這兩個專案名稱。驗證：spec「接近 1 GB 的檔案經過公開入口」兩套都成立；第一個位元組超過 60 秒就停下回報 [@backend-developer]
- [ ] 10.2 總檢查：`cd backend && uv run pytest -m 'not redis and not lint'`；PostgreSQL 同一組加 `TEST_DATABASE_URL`，0 skipped；「後端檢查」；`pnpm api:sync` 之後沒有差異；`pnpm check:specs && pnpm check:er && pnpm check:scenarios`；`pnpm --filter frontend lint && pnpm --filter frontend typecheck && pnpm --filter frontend test && pnpm --filter frontend build`；`pnpm exec openspec validate export-files --strict`；`git diff --exit-code origin/main -- docs/specs design scenario-ledger.json`。驗證：全部通過，回報 pytest 的摘要 [@backend-developer] （留著：完整的測試由主 session 在合併前以 pull request 的 CI 確認）

## Workflow follow-up

- `code-reviewer`（Codex）審查之後由 `acceptance-verifier` 逐條驗收；接近 1 GB 的案例引用 10.1 的腳本重跑一次，寫進 `acceptance.md`。
- 規格 03-03-S278 到 S281 留在 #1260；S415 到 S417、S440 到 S447 也一樣；design §#1260 的義務 由主 session 貼到 #1260。結果：歸檔時由 `ops` 寫進 #1260 的本文。
- 歸檔時 `permission-authorization` 的那一條以當時的主規格為底，只加那一個例外。
- 規格 03-03 的 `index.mdx` 進度不因本單改變：驗收列都由 #1260 結清。
