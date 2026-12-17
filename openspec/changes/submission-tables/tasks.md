# Tasks

目標是落地標記作業資料的九張表，接上成員失效交接的標記員那一側與真實的未送出作業數，並驗完 #766 移交的 03-03-S179、S180、S181（issue #772）。本單不對應任何規格頁 `## 驗收標準` 的新列。依據的文件：

- 行為：本 change 的 spec delta `specs/task-members/`、`specs/database-migration/`
- 請求、回應與錯誤碼：[api-contract.md](./api-contract.md)（沒有新端點，形狀不變）
- 做法：[design.md](./design.md) 與 [system-design.md](./system-design.md)
- 畫面：[ui-design.md](./ui-design.md)（本次無 UI 變更，沒有前端 task）
- 裁定：[clarification.md](./clarification.md)

下文的「D」指 design.md 的決策，「Q」指 clarification，「sd」指 system-design，「ac」指 api-contract。

共同約定：

- **開工前**在此 worktree 執行一次 `pnpm install`。Python 用 `uv`、JavaScript 用 `pnpm`；不得出現 `npm install` 或 `pip install`。本單不新增任何套件。
- **TDD**：每個 task 先寫失敗的測試，確認紅燈是因為預期的行為還沒做，再實作到通過；測試與實作在同一個 task 交付。路徑相對於 repo 根目錄；後端指令在 `backend/` 執行。
- **測試層**依 testing-agent-rules T1：後端 unit 放 `backend/tests/unit/task/`（跨模組的放 `backend/tests/unit/`），integration 放 `backend/tests/integration/task/`（revision 鏈與升降放 `backend/tests/integration/`）。新增的 integration 測試一律在 SQLite 與 PostgreSQL 都跑；只在 PostgreSQL 有意義的並發測試在 SQLite 回合略過，PostgreSQL 回合必須執行。
- **驗收 ID**（D10、Q10、testing-agent-rules T3）：完整驗證 Then 的後端整合測試，標題或 docstring 開頭帶 `[03-03-S179]`、`[03-03-S180]`、`[03-03-S181]`；spec 裡沒有規格 ID 的 Scenario 不帶 ID，測試名稱寫 spec 的 Scenario 名稱。
- **作業資料的寫入**：發布（#768）與提交（#779）還沒有入口，測試以 `backend/tests/support/annotation_work.py` 的輔助函式直接寫入週期、回合、快照、執行、執行項目、名額與紀錄（D10）。
- **後端全套檢查**（每個群組的最後一個 task 跑）：
  1. SQLite：`cd backend && uv run pytest -m 'not redis and not lint'`，回報摘要與 skipped 數
  2. PostgreSQL：`cd backend && TEST_DATABASE_URL=postgresql+asyncpg://... uv run pytest -m 'not redis and not lint'`（本機 `docker run postgres:16` 的測試庫），0 skipped
  3. `cd backend && uv run ruff check . && uv run ruff format --check .`
  4. `cd backend && uv run mypy --strict app tests/support`
  5. `cd backend && uv run pytest -m lint -p no:xdist tests/lint`，以及 `cd backend && uv run lint-imports`
  6. 後端契約漂移：`cd backend && uv run python -m app.scripts.export_openapi && git diff --exit-code -- openapi.json ../docs/diagrams/architecture/api.openapi.json && test -z "$(git status --porcelain -- openapi.json ../docs/diagrams/architecture/api.openapi.json)"`
  7. 前端型別漂移（repo 根目錄）：`pnpm --filter frontend api:generate && git diff --exit-code -- frontend/src/api/generated && test -z "$(git status --porcelain -- frontend/src/api/generated)"`
  8. `pnpm check:specs`；動到 `docs/` 時加 `pnpm exec notecraftapp build docs --rebuild`
- 每個群組完成就提交一次；打勾代表實作與測試都完成。

## 1. 九張表的模型與遷移

- [x] 1.1 新增 `backend/app/modules/task/work_states.py`：`RunType`／`RUN_TYPES`、`CYCLE_CLOSE_REASONS`、`IAA_COMPUTATION_STATUSES`、`AnnotationRecordStatus`／`ANNOTATION_RECORD_STATUSES`、`SUBMISSION_STATUSES`、`HistoryAction`／`HISTORY_ACTIONS`（八值）、`ANSWER_CHANGING_ACTIONS`，值照字典 §六、§七；測試 `backend/tests/unit/task/test_work_states.py` 以寫死在測試裡的預期值比對每一組（不解析字典檔），含 `ANSWER_CHANGING_ACTIONS` 是 `submitted`、`modified`、`adjudicated`，且 `HISTORY_ACTIONS` 不含 `abandoned`（D3；sd §元件清單 常數列） [@dba]
- [x] 1.2 新增九個 model，一張表一個檔：`backend/app/modules/task/models/run_cycles.py`（`TaskRunCycle`）、`trial_rounds.py`（`TaskTrialRound`）、`sample_snapshots.py`（`TaskSampleSnapshot`）、`runs.py`（`TaskRun`）、`run_items.py`（`TaskRunItem`）、`assignments.py`（`TaskAnnotationAssignment`）、`submissions.py`（`Submission`）、`annotation_records.py`（`AnnotationRecord`）、`history_events.py`（`AnnotationHistoryEvent`），由 `models/__init__.py` 匯出；欄位、可空、預設與 FK 照字典與 sd §資料模型異動（`dataset_version_id`、`dataset_item_id` 不帶 FK；`annotation_history_event` 的三個 review 來源欄與 `annotation_record_id` 不帶 FK）；每個唯一、部分唯一、索引、單欄與複合 FK 給 sd §約束命名 的完整名稱，CHECK 傳短名、值由 `work_states.py` 推出；三個 JSON 欄照 sd §JSON 欄位 用 `JSON(none_as_null=True).with_variant(JSONB(none_as_null=True), "postgresql")`；每張表與每欄都有註解。先寫失敗的單元測試 `backend/tests/unit/task/test_annotation_work_models.py`：讀 `Base.metadata` 裡九張表的每個約束與索引，斷言名稱都有、彼此不重複、長度不超過 63、集合等於 sd §約束命名 的表；三個 JSON 欄的 `none_as_null` 為真（D2、D3、D3a、D3b） [@dba]
- [x] 1.3 以 `cd backend && uv run alembic revision -m "add annotation work tables"` 建立接在 `5fc62f3609c4` 之後的 revision（`backend/alembic/versions/<日期>_<revision>_add_annotation_work_tables.py`）：只有 `CREATE TABLE` 與 `CREATE INDEX`，依相依順序建立九張表，名稱以 `op.f("…")` 寫成與 model 相同，CHECK 條件寫成模組層常數；downgrade 依反向順序 `DROP TABLE`，表內有資料也不失敗；不改任何既有表、不寫資料。測試：
  - `backend/tests/integration/task/test_task_schema.py` 的 head 結構與 model 漂移檢查涵蓋九張表（migration 之後的 head 與 model 一致）；九張表加進 `backend/tests/support/db_comments.py` 的 `LANDED_TABLES`，說明覆蓋檢查通過
  - `backend/tests/unit/test_check_constraints_match_migrations.py` 加九張表的 CHECK，比對 model 與 migration 字面相同
  - 新增 `backend/tests/integration/test_annotation_work_migration.py`：revision 的 `down_revision` 是 `5fc62f3609c4` 且是唯一 head；兩種資料庫上寫入 spec「九張表在兩種資料庫都能升級也能還原」那組資料後 upgrade → downgrade `5fc62f3609c4` → upgrade，斷言九張表不在、既有表與資料仍在、再升後九張表存在且無列
  - 新增 `backend/tests/integration/task/test_annotation_work_schema.py`：spec database-migration 的「升到最新後有九張標記作業表且沒有資料」「九張表的約束名稱在兩種資料庫相同」（逐表比對 spec 列出的名稱）「一個指派名額至多一份沒有作廢的標記紀錄」「一個任務至多一個未關閉的發布週期」「九張表擋下不合法的值」（十六次寫入，其中 `result_snapshot`、`answer_payload`、`target_agreement_overrides` 三次明確寫入 Python `None`），寫法照 `test_task_member_schema.py`（Core `insert`、CHECK 依名稱比對）
  - `backend/tests/integration/test_task_creation_migration.py` 與其他釘住目前 head 的測試，依新 head 更新斷言
  - 以上在 SQLite 與 PostgreSQL 都通過（D2、D3、D3a、D3b；spec database-migration） [@dba]
- [x] 1.4 依實作校正 `docs/diagrams/architecture/data-table-dictionary.mdx` 與 `database-schema.er.json`：九張表標題下加 `` **已落地**：Alembic revision `<1.3 的 revision id>` ``，ER 表說明同步；front matter、開頭的已落地清單（補上九張表與 revision）以及各處「21 張已落地」改為 30 張、「其餘 27 張」改為 18 張，ER 的 `meta.description` 同步；欄位、型別、約束名稱與 1.2、1.3 的實作不一致處照實作改；`pnpm check:er` 通過、`pnpm exec notecraftapp build docs --rebuild` 通過（D12） [@dba]
- [x] 1.5 跑「後端全套檢查」1–8，契約漂移兩道都零差異，回報 pytest 摘要（SQLite skipped 數、PostgreSQL 0 skipped）（D11） [@dba]

## 2. 標記員那一側的交接、作業數與讀目前作答

- [x] 2.1 新增測試輔助 `backend/tests/support/annotation_work.py`（寫入週期、回合、快照、執行、執行項目、名額、標記紀錄，可指定週期已關閉、紀錄狀態、作者與受派者；通過 `mypy --strict`）；新增 `backend/app/modules/task/repository/annotation_work.py` 的 `AnnotationWorkRepository`（本 task 只做 `current_record` 查詢，照 sd §讀目前作答；不 commit）與值物件 `AnnotationRecordRow`（不帶 `note`），由 `repository/__init__.py` 匯出；以及 `backend/app/modules/task/service/annotation_work.py` 的 `current_record`。先寫失敗的測試 `backend/tests/integration/task/test_annotation_current_record.py`：「標記員讀目前作答只回他本人受派的那一份」（別的標記員讀得 `None`、受派者讀到自己的草稿、已作廢的紀錄對任何人都不回）。S180 的端到端測試要等交接處理器，放在 2.3。兩種資料庫都通過（D8；spec task-members；Q8） [@backend-developer]
- [x] 2.2 在 `AnnotationWorkRepository` 加 `open_annotation_counts`，在 `backend/app/modules/task/service/workload.py` 以 `RecordedWorkload` 取代 `NoWorkRecorded` 成為 `TASK_WORKLOAD`（`open_work` 一個 `GROUP BY`，空集合不查詢、每個要求的 id 都有值；審核數字與 `review_pools` 為 0、不查詢），更新 `__all__` 與模組說明。先寫失敗的測試：`backend/tests/unit/task/test_workload.py` 改寫為 `RecordedWorkload` 的形狀與空集合不查詢；`backend/tests/integration/task/test_task_member_impact.py` 加「確認視窗的未送出作業數讀真實資料」（以 2.1 的輔助直接寫入資料：A 為 `2`、R 為 `0`、`pendingReviews` 為 `0`、回應欄位集合不變；另寫已關閉週期的名額不計入），既有的試算測試仍通過；`backend/tests/integration/task/test_task_member_overview.py` 斷言審核負荷與三個池子仍是 0。停用後 `openAnnotations` 變 0 的斷言要等交接處理器，放在 2.3。兩種資料庫都通過（D7；ac §getTaskMembershipImpact；Q6） [@backend-developer]
- [x] 2.3 在 `AnnotationWorkRepository` 加 `lock_held_assignments`（`ORDER BY id … FOR UPDATE OF`）、`abandon_drafts`、`release_unsubmitted`；在 `backend/app/modules/task/service/annotation_work.py` 新增 `AnnotatorWorkRelease`（非 `annotator` 直接回傳；鎖名額 → 草稿轉 `abandoned` → 沒有已提交紀錄的名額退回；只看未關閉週期；照 sd §鎖的順序；`MembershipLapse` 只在 `TYPE_CHECKING` 下 import），登錄進 `backend/app/modules/task/service/member_lapse.py` 的 `MEMBERSHIP_LAPSE_HANDLERS` 並改寫模組說明。先寫失敗的測試：
  - 新增 `backend/tests/integration/task/test_annotator_work_release.py`，經既有的停用、啟用、移除端點驗：`[03-03-S179]` 停用標記員保留已提交、退回未提交（含交接恰好一次、讀成員管理時 A 不在啟用中的標記員、停用後試算 `openAnnotations` 為 0）；移除標記員的作業後果與停用相同；`[03-03-S181]` 重新啟用不會自動取回作業（含沒有呼叫任何後續處理、`openAnnotations` 為 0）；已關閉週期的作業不受停用影響（停用前 `openAnnotations` 為 1）；停用審核員那一列不動他的標記作業（標記員那一列 `openAnnotations` 為 1）；被拒的停用與移除不動任何作業（`401`、`403`、`404`、`403`）
  - 同檔的「後續處理失敗時停用不生效」：monkeypatch `member_lapse.MEMBERSHIP_LAPSE_HANDLERS` 為 `(AnnotatorWorkRelease(), Failing())`（`Failing.release` 丟例外），讓標記員那一側先真的寫入再整筆 rollback；斷言回 `500 INTERNAL_ERROR`、那一列仍是啟用、任務 `revision` 不變、名額的受派者、草稿的 `status` 與 `abandoned_at` 都回到停用前的值
  - `backend/tests/integration/task/test_annotation_current_record.py` 加 `[03-03-S180]` 接手的人看不到前任的草稿（經停用端點 → 名額直接改派給 B → B 與 A 讀都得 `None` → B 寫入自己的草稿成功、A 的作廢紀錄不變 → B 只讀到自己那份）
  - `backend/tests/unit/task/test_member_lapse.py` 改為斷言登錄清單恰好含一個 `AnnotatorWorkRelease`，且對 `reviewer`、`project_owner` 的 lapse 不發任何查詢
  - `backend/tests/integration/task/test_task_member_lapse.py` 依新的登錄清單調整，原本的交接點行為仍通過
  - 以上在 SQLite 與 PostgreSQL 都通過（D4、D5、D6、D8；spec task-members；Q7、Q10） [@backend-developer]
- [x] 2.4 新增 `backend/tests/integration/task/test_annotator_work_release_race.py`（只在 PostgreSQL 回合執行，SQLite 回合略過），步驟照 D6：
  1. 另開一條連線開交易，`FOR UPDATE` 鎖住 A 受派的名額並寫入一份已提交紀錄，先不提交
  2. 以 `asyncio.create_task` 發出停用 A 的請求
  3. 輪詢 `pg_stat_activity`（`wait_event_type = 'Lock'`）或 `pg_locks`（`granted = false`），直到停用那條連線在等鎖（設上限時間，逾時即失敗）
  4. 提交第 1 步的交易，再 `await` 停用的結果
  5. 斷言停用回 `200`、該名額仍指派給 A 且紀錄是已提交、A 的其他未提交名額退回

  實作時暫時拿掉 `lock_held_assignments` 的呼叫跑一次，確認測試轉紅再恢復；PostgreSQL 回合通過且 0 skipped（D6；spec「停用與同一個名額的提交同時發生時已提交的名額保留」） [@backend-developer]

- [x] 2.5 依實作校正 `docs/diagrams/architecture/backend-modules.mdx`：§預定模組與資料表歸屬、§task 分層表、§03-03 成員管理（交接點、數字來源、`member_lapse.py` 與 `workload.py` 兩列、Class 圖、Sequence 圖）、§標記作業資料、§已知限制 中「規劃中」的寫法改成現況，類別與函式名稱、檔案路徑、約束名稱、JSON 欄型別與鎖的順序與實作一致；§決策紀錄 加一列實作紀錄（照 `openspec/config.yaml` context 的常駐文件四條寫法）；`pnpm exec notecraftapp build docs --rebuild` 通過（D12） [@backend-developer]
- [x] 2.6 結清 `scenario-ledger.json`：刪除 `03-03-S180` 的 `moved` 項目；`03-03-S179`、`03-03-S181` 改成 owner 項目：刪掉 `status` 與 `issue` 兩個鍵、加 `owner: "integration"`，note 寫明 e2e 驗畫面、資料面的 Then 只在後端整合測試看得到。`e2e/task-management/task-members.spec.ts` 第 518 行的測試標題拿掉「this change's half … waits for #772」的寫法，改寫成它驗的內容（停用與啟用那一列），`[03-03-S179][03-03-S181]` 兩個 ID 不變。`pnpm check:scenarios` 一律以 0 結束，所以通過的判定是：輸出裡這三個 ID 沒有任何發現（含 `EXPIRED`、`OWNER_UNTAGGED`、`NO_OWNER`、`OWNER_NOT_NEEDED`）（D10；Q10） [@backend-developer]
- [ ] 2.7 跑「後端全套檢查」1–8；後端 `openapi.json` 與文件站副本、前端產生的型別都零差異（本 change 不改任何端點，ac §端點總覽）；回報 pytest 摘要（SQLite skipped 數、PostgreSQL 0 skipped）（D11） [@backend-developer]

## Workflow follow-up

- `ops` 歸檔時依 clarification §交給後續產出 在後續 issue 本文記下：
  - #768：Q3 的依賴待確認（#737 要不要排到 #768 之前，在 #768 移到 Ready 前處理）
  - #780：Q5（審核單位指派給哪位審核員要存下還是推導）與 Q6（審核負荷與三個池子由 #780、#781 接上）
  - #770、#781：Q8（已作廢的前任草稿由誰、在哪裡讀，在需要時決定）
  - #772：勾掉本文「從 #766 移交的驗收」的各項
- PR 本文寫 P1 的結論（04-01 不改，以「對帳後不需改規格」結清 issue 第 1 點），並在「待維護者確認」列出規格 03-03 §業務流程 缺「成員停用或移除 → 作業退回未指派 → 重新指派或排除」一段（clarification §另記）
