# Design

## Context

動機見 proposal.md §Why。本文件只記決策、取捨、風險與遷移；元件清單、Class 圖、三張 Sequence 圖、每張表的欄位與索引已寫在 system-design.md，不重抄，各決策指回那裡的段落。

現況與限制：

- `task` 模組已有成員失效的交接點（`service/member_lapse.py`，登錄清單是空的）與作業數來源（`service/workload.py`，一律回 0），兩者都是 #766 留下的接縫（#766 design D8、D20）。本 change 只在這兩個接縫上掛實作，不改成員管理的服務、路由與授權
- 最新的 Alembic revision 是 `5fc62f3609c4`；資料集組（#737）、排除紀錄（#770）、審核組（#780、#781）都還沒有表
- 發布（#768）與提交（#779）都還沒有寫入入口，作業資料只能由測試直接寫入
- 九張表的結構以 `docs/diagrams/architecture/data-table-dictionary.mdx` §六、§七 為準；字典、ER 與 `backend-modules.mdx` 已在規劃階段改好（system-design §常駐文件異動、§資料模型異動）

## Goals / Non-Goals

**Goals:**

- 九張表以一個只有 `CREATE TABLE`／`CREATE INDEX` 的 revision 落地，SQLite 與 PostgreSQL 都能升、降、再升
- 標記員停用或移除時的資料後果（03-03-S179、S180、S181）在同一個交易裡完成，失敗時整筆不生效
- 確認視窗的 `openAnnotations` 讀真實資料；`openapi.json` 零差異
- 讀作答只有一個出口，接手的人與前任都讀不到作廢的草稿

**Non-Goals（設計層的邊界，功能範圍見 proposal §Non-goals）：**

- 不新增 `app/core/` 元件、不新增跨模組 import、不加 `ignore_imports`
- 不寫歷程事件、不寫稽核、不動 `task_membership.last_activity_at`（system-design §交接處理器 第 5 步）
- 不寫 worker 程式；`submission` 只落表，沒有寫入路徑
- 不處理週期關閉時未提交作業的去向（SD-1，#768）、`task.current_run_cycle_id`（SD-3，#768）

## Decisions

### D1：`submission` 是一次背景評分工作，五維定址由名額加紀錄承載

照字典：`submission` 只記評分工作跑到哪，不存答案與結果；04-02 的五維定址由 `task_annotation_assignment` 加 `annotation_record`，再加執行、回合與成員資格推導，標記員紀錄的審核員維不存佔位值。「一式 N 份不互相覆寫」由部分唯一索引 `ix_annotation_record_run_assignment_not_abandoned` 保證。

- 對應：clarification Q1、Q2；system-design §工作假設與 system-analysis 待決的處理 第 1、2 列
- 替代方案：另建一張「提交紀錄」表取代 §七 的設計。不採用：與 `annotation_record` 重複，交接處理器與作答讀取要多指一張表

### D2：本單落九張表；資料集的兩欄 `NOT NULL`、不帶 FK

落發布與執行組五張、指派名額、`submission`、標記紀錄、歷程事件。`task_run_cycle.dataset_version_id` 與 `task_run_item.dataset_item_id` 不可空、不帶 FK，FK 由資料集組（#737）的 migration 補上。排除紀錄、審核組六張、IAA 結果、`task.current_run_cycle_id` 不落。

- 對應：clarification Q3、Q4；system-design §資料模型異動（三種做法的比較表與「不隨這一批落地的」）
- 替代方案：先落資料集骨架（替 #737 定一半結構，違反一張表由所屬模組落地）；兩欄可空（`dataset_item_id` 是主鍵的一部分，不能可空）。都不採用

### D3：一個 revision、模型一表一檔、CHECK 值集中在 `work_states.py`

revision 接在 `5fc62f3609c4` 之後，只建表與索引；downgrade 依反向相依順序 `DROP TABLE`。九個 model 放 `backend/app/modules/task/models/`，一張表一個檔案，由 `models/__init__.py` 匯出。CHECK 的值由 `backend/app/modules/task/work_states.py` 推出，與 `statuses.py` 同一個做法；migration 的 CHECK 條件寫成模組層常數，由 `tests/unit/test_check_constraints_match_migrations.py` 比對兩邊字面相同。九張表與每一欄都有註解，加進 `tests/support/db_comments.py` 的 `LANDED_TABLES`。

- 對應：system-design §元件清單（Model、常數兩列）、§資料模型異動（每張表一列與「模型與測試的連動」）
- 替代方案：把 CHECK 值併進 `statuses.py`。不採用：那份是任務狀態與標記階段，讀者不同

### D3a：每個約束與索引都明確命名

`NAMING_CONVENTION` 只用第一欄組名字，九張表有多組會撞名（例如 `task_run` 的兩個部分唯一、`task_run_item` 指向 `task_run` 的單欄與複合 FK）。所以每個唯一、部分唯一、索引、單欄與複合 FK 都在 model 上給完整名稱，CHECK 傳短名由命名規則補表名，名稱一律照 system-design §約束命名 的表，migration 以 `op.f("…")` 寫同一個名稱。新增一個讀 `Base.metadata` 的單元測試，斷言九張表的每個約束與索引都有名稱、彼此不重複、長度不超過 63 個字元（PostgreSQL 超過會靜默截斷）。

- 對應：system-design §約束命名；spec database-migration「九張表的約束名稱在兩種資料庫相同」
- 替代方案：改 `NAMING_CONVENTION` 改用全部欄位。不採用：會改到既有已落地表的約束名稱，要多一次 migration

### D3b：三個 JSON 欄用 `jsonb` 並把 `None` 存成 SQL `NULL`

`task_sample_snapshot.target_agreement_overrides`、`annotation_record.answer_payload`、`annotation_history_event.result_snapshot` 的型別是 `JSON(none_as_null=True).with_variant(JSONB(none_as_null=True), "postgresql")`：Python `None` 一律存成 SQL `NULL`，所以兩個 NOT NULL 欄與 `ck_annotation_history_event_snapshot_for_answer_changes` 擋得住明確傳入的 `None`。不加檢查 JSON 型別的 CHECK。

- 對應：system-design §JSON 欄位；spec database-migration「九張表擋下不合法的值」的三次 `None` 寫入
- 替代方案：沿用 `JSON` 預設。不採用：`None` 會存成 JSON `null` 字面值，NOT NULL 與 CHECK 都擋不住；用 `json` 而非 `jsonb` 也和 `task` 組已落地的 JSON 欄不一致

### D4：交接處理器只處理標記員、只看未關閉的週期，停用與移除相同

`AnnotatorWorkRelease` 登錄進 `MEMBERSHIP_LAPSE_HANDLERS`；`task_role` 不是 `annotator` 時直接回傳。對 `lapse.membership_id` 那一列在未關閉週期受派的名額：鎖名額 → 草稿轉 `abandoned`（寫 `abandoned_at`、保留作者）→ 沒有已提交紀錄的名額受派者改空值。`lapse.kind` 不影響做法。重新啟用不呼叫處理器。

- 對應：system-design §交接處理器、§Scenario: 停用標記員保留已提交、退回未提交、§Scenario: 重新啟用不會自動取回作業；#766 design D8 的處理器契約
- 替代方案：已關閉週期的作業也一起退回。不採用：已關閉的週期是歷史，關閉時的處理屬 #768（SD-1）

### D5：已提交的名額保留受派者

`release_unsubmitted` 以 `NOT EXISTS`（已提交紀錄）排除已提交的名額，只退回還沒提交的。

- 對應：clarification Q7；規格 03-03 §移除與停用的後果 表「全部保留」
- 替代方案：已提交的也清掉受派者，靠推導順序讓畫面不變。不採用：#770 的未指派清單會誤列已提交的作業

### D6：先鎖名額再寫、照全域鎖順序，SQLite 靠檔案寫入鎖

PostgreSQL 先 `SELECT … ORDER BY a.id FOR UPDATE OF task_annotation_assignment` 拿到名額列鎖，第 3、4 步各是新語句、取新快照，所以看得到在等鎖期間提交的那筆；SQLite 不產生 `FOR UPDATE` 子句，由成員異動的寫入鎖序列化。

碰到標記作業資料的寫入交易都照同一個全域順序拿列鎖：`task` → `task_membership` → `task_annotation_assignment`（多列依 `id` 遞增）→ `annotation_record`；可以跳過某一層，不可以倒過來。交接處理器在成員異動已持有 `task` 與 `task_membership` 列鎖之後才鎖名額，符合這個順序。

PostgreSQL 的並發測試（照 #766 `test_task_member_writes.py`、`test_task_invitation_acceptance_races.py` 的寫法）：

1. 另開一條連線開交易，`FOR UPDATE` 鎖住 A 受派的名額並寫入一份已提交紀錄，先不提交
2. 以 `asyncio.create_task` 發出停用 A 的請求
3. 輪詢 `pg_stat_activity`（`wait_event_type = 'Lock'`）或 `pg_locks`（`granted = false`），確認停用那條連線正在等這個名額的鎖
4. 提交第 1 步的交易，再 `await` 停用的結果
5. 斷言停用回 `200`、該名額仍指派給 A、紀錄是已提交

拿掉 `lock_held_assignments` 時，第 3 步等不到鎖等待、或第 5 步的名額被退回，測試必須轉紅；實作時要實際拿掉一次確認紅燈。

- 對應：system-design §交接處理器「為什麼先鎖再寫」、§交易、並發與 session；clarification §交給後續產出
- 對應：system-design §鎖的順序
- 前提：#777、#779 的存草稿與提交先寫自己那一列 `task_membership`、再鎖同一個名額列、最後寫紀錄（SD-2），由那兩張單負責；這個契約記在 `backend-modules.mdx` §已知限制
- 替代方案：只靠單一 `UPDATE … WHERE NOT EXISTS`。不採用：READ COMMITTED 下子查詢用語句開始時的快照，會把剛提交的名額退回

### D7：作業數只算標記員那一側

`RecordedWorkload` 取代 `NoWorkRecorded` 成為 `TASK_WORKLOAD`：`open_work` 以一個 `GROUP BY` 算每列成員資格在未關閉週期受派、沒有已提交紀錄的名額數；`pending_reviews`、`completed_reviews` 與 `review_pools` 仍是 0，不查詢。成員清單只對審核員讀數字，所以清單上的數字不變；確認視窗的 `openAnnotations` 變真實值。

- 對應：clarification Q6；system-design §數字來源；api-contract §getTaskMembershipImpact
- 替代方案：一次算齊審核負荷與三個池子。不採用：審核組的表不在本單

### D8：`current_record` 是標記員讀自己那一份作答的唯一出口，不開讀已作廢紀錄的路徑

`backend/app/modules/task/service/annotation_work.py` 的 `current_record` 只回「名額目前受派者本人、作者是他、沒有作廢」的那一份，回傳值不帶 `note`，不 JOIN 任何資料集或答案表。它不是所有讀取的出口：審核員在審核單位內讀受審者那一份、專案負責人在標記結果讀已提交的作答，由 #780、#770 各自的讀取函式做。本單沒有任何讀已作廢紀錄的函式或端點；呼叫端（#777、#779）自己掛授權。負向測試：停用 → 改派 → 以接手者與前任各讀一次都得 `None`；別的標記員讀不到受派者的草稿。

之後的讀取路徑（#770、#780、#781 與任何讀 `annotation_record` 的函式）都要守的限制：`status = 'abandoned'` 的紀錄一律不回給接手的人，也不得出現在以「這個名額目前的作答」為意義的回應裡；要讀已作廢紀錄必須另寫只讀已作廢紀錄的函式，授權由需要它的畫面決定，不得放寬 `current_record` 或在既有讀取裡拿掉 `<> 'abandoned'` 的條件。

- 對應：clarification Q8、§交給後續產出；system-design §讀目前作答、§權限檢查點、§欄位遮蔽與測試集答案隔離；Hard Rule 6
- 替代方案：開放專案負責人讀已作廢紀錄。不採用：要開時由需要的畫面（#770、#781）依它的授權來定

### D9：評分工作的觸發成員照字典必填

`submission.submitted_by_membership_id` 照字典 `NOT NULL`；本單沒有寫入者，觸發成員記誰與人工重送留在字典 §待決 第 4 列，交給 #781、#784。

- 對應：clarification Q9；system-design §工作假設與 system-analysis 待決的處理 第 9 列
- 替代方案：先改可空。不採用：寫入者不存在時先定語意，日後要改還要多一次 migration

### D10：S179–S181 以服務層與整合測試驗完，ledger 結清

測試直接寫入週期、執行、名額與紀錄，再呼叫既有的成員管理端點與 `current_record`。完整驗證 Then 的測試在標題或 docstring 開頭帶 `[03-03-S179]`、`[03-03-S180]`、`[03-03-S181]`。`scenario-ledger.json`：S180 的 `moved` 項目刪除（只剩後端整合一個位置）；S179、S181 已由 `e2e/task-management/task-members.spec.ts` 標過，加上後端整合後是兩個位置，`partial` 項目改成 owner 項目：`status` 與 `issue` 兩個鍵都刪掉、加 `owner: "integration"`，note 寫明資料面的 Then 只在整合測試看得到。`pnpm check:scenarios` 一律以 0 結束，所以「通過」是指輸出裡這三個 ID 沒有任何發現（含 `EXPIRED`、`OWNER_UNTAGGED`、`NO_OWNER`、`OWNER_NOT_NEEDED`）。`e2e/task-management/task-members.spec.ts` 第 518 行的測試標題還寫著「waits for #772」，改成現況，ID 不變。

- 對應：clarification Q10；testing-agent-rules T3；`scripts/check-scenario-coverage.mjs` 的 owner 規則
- 替代方案：等 #768、#779 有入口再驗端到端。不採用：重複驗證

### D11：不改任何端點形狀，契約漂移零差異

三個端點的路徑、operationId、請求、回應、錯誤碼、授權都不變；交接失敗回既有的 `500 INTERNAL_ERROR`。`error-codes.mdx`、`endpoint-authorization.mdx`、`frontend-routes.mdx` 不改。每個動到 `backend/` 的群組最後跑後端與前端兩道契約漂移檢查，結果必須零差異。

- 對應：api-contract §共用契約、§常駐文件異動；ui-design（無 UI 變更）

### D12：常駐文件的校正由寫那段的角色做

字典與 ER 的「已落地」標記（21 張 → 30 張，Alembic revision 為本 change 新的 revision）由 `dba` 在 migration 的群組裡加，`pnpm check:er` 通過；`backend-modules.mdx` 的 §標記作業資料、§03-03 成員管理、§預定模組與資料表歸屬、§已知限制 由 `backend-developer` 依實作把「規劃中」的寫法改成現況。不另派 `technical-writer`。

- 對應：system-design §常駐文件異動、§資料模型異動；`openspec/config.yaml` rules.tasks

## Risks / Trade-offs

- [資料集兩欄沒有 FK，可寫入不存在的資料集 ID] → 本單沒有寫入路徑；#768 的發布經 `dataset` service 確認；#737 的 migration 補 FK 時，PostgreSQL 的 `ADD CONSTRAINT` 會驗既有列，SQLite 比照 `be8c6af4c475` 只在空表時重建
- [#777、#779 沒有先鎖名額，交接仍可能退回剛提交的名額；或鎖的順序倒過來造成死結] → SD-2 與全域鎖順序已寫進 system-design §鎖的順序 與 `backend-modules.mdx` §已知限制；#777、#779 的規劃要引用
- [約束名稱撞名或超過 63 字元被截斷] → D3a 的明確命名與 metadata 單元測試
- [歷程事件以 RESTRICT 指向 `account_session`，13 個月清除的 `SessionReferenceChecker` 仍是 `NoSessionReferences`] → 本單沒有寫歷程的路徑，表是空的；第一個寫歷程的 change（#777 起）接上 checker（SD-5）
- [排除紀錄還沒有，作業數不扣已排除的名額] → 排除紀錄表由 #770 落地，同一個查詢加「沒有排除紀錄」的條件；在那之前沒有任何排除寫入，數字不會偏
- [S179、S181 只在 owner 層驗資料面，e2e 只驗畫面] → 兩層的分工寫進 ledger note；#768、#779 有入口後的端到端旅程不重複貼 ID
- [交接處理器丟例外讓停用整筆失敗] → 規格要求的行為（同一個動作、失敗不生效）；回既有 `500`，前端已有試算或寫入失敗的通知
- [九張表的 CHECK 字面在 model 與 migration 兩處] → `test_check_constraints_match_migrations.py` 比對，漂移即失敗

## Migration Plan

1. 部署：新 revision 只有 `CREATE TABLE` 與 `CREATE INDEX`，不改既有表、不寫資料，可在服務上線前執行 `alembic upgrade head`；不需停機，舊程式碼不讀這九張表
2. 驗證：SQLite 與 PostgreSQL 都跑 upgrade → downgrade（回 `5fc62f3609c4`）→ upgrade，降回時九張表有資料也不失敗
3. 回滾：
   - 只回滾程式：把 `MEMBERSHIP_LAPSE_HANDLERS` 改回空、`TASK_WORKLOAD` 改回 `NoWorkRecorded`，表留著不影響舊行為
   - 連資料表一起回滾：`alembic downgrade 5fc62f3609c4`，依反向順序刪九張表；表內若已有列會一併遺失（本單沒有建立作業資料的寫入路徑，正式環境在 #768 上線前這九張表是空的），#768 上線後要回滾先備份
4. 前端不需部署；`openapi.json` 與產生的型別零差異
