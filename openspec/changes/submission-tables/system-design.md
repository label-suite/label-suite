# System Design

本文件是 change `submission-tables`（issue #772）的後端設計。脈絡基準是同目錄的 `system-analysis.md`；它的 12 個待決問題已由 `clarification.md` 的 Q1–Q10 與 P1 決議；本設計原本依三個工作假設（A1、A2、A3）畫，三個都照假設定案，逐條標「已確認（Q#）」，對照見 [§工作假設與 system-analysis 待決的處理](#工作假設與-system-analysis-待決的處理)。

本 change **沒有新端點**，也不改既有端點的形狀（見 `api-contract.md`）。它做三件事：

1. 落地九張表（Alembic 一個 revision，`task` 模組的 model 各一個檔案）
2. 在成員失效的交接點登錄標記員那一側的處理器（03-03-S179、S180、S181 的資料面）
3. 把成員管理讀作業數的來源換成讀真實資料（只有「未送出的標記作業數」，審核那一側仍是 0）

分層與回應包裝照定案：模組內分層 `app/modules/task/`，成功回應包一層 envelope；本 change 沒有新的回應。

## 分層與類別

### 元件清單

全部在 `backend/app/modules/task/`（[ADR-003 D14](../../../docs/development/adr/003-backend-architecture.mdx#d14-後端業務模組的切分)；`backend-modules.mdx` §預定模組與資料表歸屬：`run`、`annotation` 組都歸 `task`）。

| 層         | 元件                                                                                                                                                                                                                                                                                                                                           | 新增／修改／沿用              | 職責                                                                                                                                                                                                                                                                                                     |
| :--------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Router     | `router/members.py` 的 `update_task_membership_status`、`delete_task_membership`、`get_task_membership_impact`                                                                                                                                                                                                                                 | 沿用，不改                    | 停用、啟用、移除與確認視窗的數字；本 change 只改它們背後的處理器與數字來源                                                                                                                                                                                                                               |
| Service    | `service/members.py` 的 `TaskMemberService`（`set_status`、`remove`）                                                                                                                                                                                                                                                                          | 沿用，不改                    | 鎖任務列、改成員狀態、依序呼叫 `member_lapse.MEMBERSHIP_LAPSE_HANDLERS`、擁有交易（commit／rollback）                                                                                                                                                                                                    |
| Service    | `service/member_reads.py` 的 `TaskMemberReads.impact`、`overview`                                                                                                                                                                                                                                                                              | 沿用，不改                    | 呼叫當下讀 `workload.TASK_WORKLOAD`                                                                                                                                                                                                                                                                      |
| Service    | `service/member_lapse.py`                                                                                                                                                                                                                                                                                                                      | 修改                          | `MEMBERSHIP_LAPSE_HANDLERS` 由 `()` 改成 `(AnnotatorWorkRelease(),)`；模組說明改寫成「標記員那一側已登錄」                                                                                                                                                                                               |
| Service    | `service/annotation_work.py` 的 `AnnotatorWorkRelease`                                                                                                                                                                                                                                                                                         | 新增                          | 實作 `MembershipLapseHandler`：標記員的成員資格停用或移除時，在成員異動的交易裡鎖住他受派的名額、草稿轉 `abandoned`、未提交的名額受派者改空值；其他角色什麼都不做                                                                                                                                        |
| Service    | `service/annotation_work.py` 的 `current_record`                                                                                                                                                                                                                                                                                               | 新增                          | 標記員讀自己那一份作答的唯一出口（審核員、專案負責人的讀取另有函式）：只回「目前受派者本人、沒有放棄」的那一份，接手的人讀不到前任（S180、Hard Rule 6）                                                                                                                                                  |
| Service    | `service/workload.py` 的 `RecordedWorkload`                                                                                                                                                                                                                                                                                                    | 新增（取代 `NoWorkRecorded`） | 實作 `TaskWorkloadReader`：`open_annotations` 讀真實資料，審核三個數字與三個池子是 0                                                                                                                                                                                                                     |
| Repository | `repository/annotation_work.py` 的 `AnnotationWorkRepository`、值物件 `AnnotationRecordRow`                                                                                                                                                                                                                                                    | 新增                          | 鎖名額、作廢草稿、退回名額三個寫入（條件式 `UPDATE`），作業數 `GROUP BY` 與讀目前紀錄兩個查詢；不 commit                                                                                                                                                                                                 |
| Repository | `repository/member_writes.py` 的 `TaskMemberWriteRepository.lock_task`                                                                                                                                                                                                                                                                         | 沿用                          | 成員異動先鎖任務列，交接處理器在這個鎖之內跑                                                                                                                                                                                                                                                             |
| Model      | `models/run_cycles.py` `TaskRunCycle`、`trial_rounds.py` `TaskTrialRound`、`sample_snapshots.py` `TaskSampleSnapshot`、`runs.py` `TaskRun`、`run_items.py` `TaskRunItem`、`assignments.py` `TaskAnnotationAssignment`、`submissions.py` `Submission`、`annotation_records.py` `AnnotationRecord`、`history_events.py` `AnnotationHistoryEvent` | 新增                          | 一張表一個檔案（沿用 `models/__init__.py`「one file each」的慣例）；欄位、可空、限制照字典 §六、§七                                                                                                                                                                                                      |
| 常數       | `work_states.py`                                                                                                                                                                                                                                                                                                                               | 新增                          | 各表 CHECK 的值：`RunType`／`RUN_TYPES`、`CYCLE_CLOSE_REASONS`、`IAA_COMPUTATION_STATUSES`、`AnnotationRecordStatus`／`ANNOTATION_RECORD_STATUSES`、`SUBMISSION_STATUSES`、`HistoryAction`／`HISTORY_ACTIONS`（八個）、`ANSWER_CHANGING_ACTIONS`；model 的 CHECK 由它們推出，與 `statuses.py` 同一個做法 |
| Schemas    | —                                                                                                                                                                                                                                                                                                                                              | 無                            | 沒有新的請求或回應                                                                                                                                                                                                                                                                                       |
| core       | `app/core/db.py` 的 `Base`、`UtcDateTime`、`NAMING_CONVENTION`；`app/core/clock.py` 的 `utc_now`；`app/core/permissions.py` 的 `TaskRole`                                                                                                                                                                                                      | 沿用                          | model 基底、UTC 時間欄、約束命名；處理器只比對任務角色                                                                                                                                                                                                                                                   |

**先搜尋再新增**（[R1](../../../docs/development/rules/agent-rules.mdx#r1-先搜尋再新增)）：搜過 `app/core/`（`db.py`、`clock.py`、`authz.py`、`errors.py`）與 `app/modules/task/`（`repository/member_writes.py`、`repository/memberships.py`、`service/member_lapse.py`、`service/workload.py`、`statuses.py`）。沒有現成的「鎖一批名額」或「讀目前作答」元件；交接點的 Protocol、數字來源的 Protocol 與任務列鎖都沿用，**不新增任何 `app/core/` 元件**。CHECK 值的集中處沿用 `statuses.py` 的做法另開 `work_states.py`，不塞進 `statuses.py`（那份是任務狀態與標記階段，兩組值的讀者不同）。

**跨模組**：沒有新的跨模組呼叫，不加 `ignore_imports`。九張表對 `users`、`account_session` 的參照都是 model 上以字串宣告的 FK（`ForeignKey("users.id")`），與既有 `task` model 相同，不 import `account`。稽核寫入與權限檢查沒有新增：成員異動的授權沿用 `require_permission(task.members.manage)`（`app/core/authz.py`），交接處理器不寫稽核（規格沒有要求，`audit_registry` 不加動作）。

**循環 import**：`member_lapse.py` 在模組層建 `MEMBERSHIP_LAPSE_HANDLERS`，要 import `annotation_work.AnnotatorWorkRelease`；`annotation_work.py` 只在型別檢查時 import `MembershipLapse`（`if TYPE_CHECKING:`，搭配 `from __future__ import annotations`），執行期不回頭 import `member_lapse`。數字來源 `RecordedWorkload` 要在執行期建 `OpenWork`，所以直接寫在 `workload.py`，不另開檔。

### Class Diagram

Model 只畫屬性；表與表的 FK、多重性以 [ER 圖](../../../docs/diagrams/architecture/database-schema.er.json) 與字典為準，這裡不畫關聯線。

```mermaid
classDiagram
  direction LR
  class TaskMembersRouter {
    <<router members.py（沿用）>>
    +update_task_membership_status(request, response, _task_id UUID, membership_id str, grant AccessGrant, service TaskMemberService) ApiResponse~TaskMemberData~
    +delete_task_membership(_task_id UUID, membership_id str, grant AccessGrant, service TaskMemberService) Response
    +get_task_membership_impact(request, response, _task_id UUID, membership_id str, grant AccessGrant, service TaskMemberService) ApiResponse~TaskMembershipImpactData~
  }
  class TaskMemberService {
    <<service members.py（沿用）>>
    +set_status(grant AccessGrant, membership_id UUID, status str) TaskMemberData
    +remove(grant AccessGrant, membership_id UUID) None
    +impact(grant AccessGrant, membership_id UUID) TaskMembershipImpactData
  }
  class MembershipLapseHandler {
    <<Protocol member_lapse.py（沿用）>>
    +release(db AsyncSession, lapse MembershipLapse) None
  }
  class MembershipLapse {
    <<frozen dataclass member_lapse.py（沿用）>>
    +task_id UUID
    +membership_id UUID
    +task_role TaskRole
    +kind LapseKind
    +at datetime
  }
  class AnnotatorWorkRelease {
    <<service annotation_work.py（新增）>>
    +release(db AsyncSession, lapse MembershipLapse) None
  }
  class current_record {
    <<service annotation_work.py 模組層函式（新增）>>
    +current_record(db AsyncSession, task_id UUID, run_id UUID, assignment_id UUID, membership_id UUID) AnnotationRecordRow | None
  }
  class TaskWorkloadReader {
    <<Protocol workload.py（沿用）>>
    +open_work(db AsyncSession, task_id UUID, membership_ids Collection~UUID~) Mapping~UUID, OpenWork~
    +review_pools(db AsyncSession, task_id UUID) ReviewPools
  }
  class RecordedWorkload {
    <<service workload.py（新增，取代 NoWorkRecorded）>>
    +open_work(db AsyncSession, task_id UUID, membership_ids Collection~UUID~) Mapping~UUID, OpenWork~
    +review_pools(db AsyncSession, task_id UUID) ReviewPools
  }
  class AnnotationWorkRepository {
    <<repository annotation_work.py（新增）>>
    +lock_held_assignments(task_id UUID, membership_id UUID) list~UUID~
    +abandon_drafts(task_id UUID, membership_id UUID, at datetime) int
    +release_unsubmitted(task_id UUID, membership_id UUID, at datetime) int
    +open_annotation_counts(task_id UUID, membership_ids Collection~UUID~) dict~UUID, int~
    +current_record(task_id UUID, run_id UUID, assignment_id UUID, membership_id UUID) AnnotationRecordRow | None
  }
  class AnnotationRecordRow {
    <<frozen dataclass repository（新增）>>
    +id UUID
    +author_membership_id UUID
    +status AnnotationRecordStatus
    +answer_payload dict
    +version int
    +saved_at datetime
    +submitted_at datetime | None
  }
  class TaskRunCycle {
    <<model run_cycles.py>>
    +id UUID
    +task_id UUID
    +cycle_no int
    +dataset_version_id UUID
    +config_version_id UUID
    +selection_seed str
    +selection_algorithm_version str
    +opened_at datetime
    +closed_at datetime | None
    +close_reason str | None
    +rejection_reason str
  }
  class TaskTrialRound {
    <<model trial_rounds.py>>
    +id UUID
    +task_id UUID
    +task_run_cycle_id UUID
    +round_no int
    +guideline_version_id UUID
    +sampling_value int
    +prior_round_findings str | None
    +guideline_change_summary str | None
    +no_change_reason str | None
    +iaa_computation_status str
    +created_by_user_id UUID
    +created_at datetime
    +completed_at datetime | None
  }
  class TaskSampleSnapshot {
    <<model sample_snapshots.py>>
    +id UUID
    +task_run_cycle_id UUID
    +selection_seed str
    +selection_algorithm_version str
    +requested_sampling_value int | None
    +target_agreement_overrides dict
    +min_annotators int
    +selection_manifest_ref str
    +selected_item_digest str
    +locked_at datetime
    +locked_by_user_id UUID
  }
  class TaskRun {
    <<model runs.py>>
    +id UUID
    +task_id UUID
    +task_run_cycle_id UUID
    +run_type str
    +trial_round_id UUID | None
    +sample_snapshot_id UUID
    +guideline_version_id UUID
    +item_count int
    +publication_idempotency_key str
    +publication_request_digest str
    +created_by_user_id UUID
    +created_at datetime
  }
  class TaskRunItem {
    <<model run_items.py>>
    +task_run_id UUID
    +dataset_item_id UUID
    +task_run_cycle_id UUID
    +list_position int
  }
  class TaskAnnotationAssignment {
    <<model assignments.py>>
    +id UUID
    +task_id UUID
    +task_run_id UUID
    +dataset_item_id UUID
    +slot_no int
    +assignee_membership_id UUID | None
    +created_at datetime
    +updated_at datetime
  }
  class Submission {
    <<model submissions.py>>
    +id UUID
    +task_id UUID
    +task_run_id UUID
    +submitted_by_membership_id UUID
    +idempotency_key str
    +request_digest str
    +status str
    +celery_task_id str | None
    +failure_code str | None
    +created_at datetime
    +started_at datetime | None
    +finished_at datetime | None
  }
  class AnnotationRecord {
    <<model annotation_records.py>>
    +id UUID
    +task_id UUID
    +run_id UUID
    +assignment_id UUID
    +author_membership_id UUID
    +answer_payload dict
    +note str | None
    +version int
    +status str
    +saved_at datetime
    +submitted_at datetime | None
    +abandoned_at datetime | None
  }
  class AnnotationHistoryEvent {
    <<model history_events.py>>
    +id UUID
    +task_id UUID
    +run_id UUID
    +assignment_id UUID
    +event_no int
    +actor_membership_id UUID
    +actor_task_role str
    +account_session_id UUID | None
    +action str
    +output_key str | None
    +reason str
    +result_snapshot dict | None
    +started_at datetime | None
    +lead_time_ms int | None
    +occurred_at datetime
    +annotation_record_id UUID | None
    +review_revision_id UUID | None
    +arbitration_vote_id UUID | None
    +exception_resolution_id UUID | None
  }
  TaskMembersRouter --> TaskMemberService
  TaskMemberService ..> MembershipLapseHandler : 停用、移除時
  TaskMemberService ..> TaskWorkloadReader : 讀 TASK_WORKLOAD
  AnnotatorWorkRelease ..|> MembershipLapseHandler
  AnnotatorWorkRelease ..> MembershipLapse
  RecordedWorkload ..|> TaskWorkloadReader
  AnnotatorWorkRelease --> AnnotationWorkRepository
  RecordedWorkload --> AnnotationWorkRepository
  current_record --> AnnotationWorkRepository
  AnnotationWorkRepository ..> AnnotationRecordRow
  AnnotationWorkRepository ..> TaskAnnotationAssignment
  AnnotationWorkRepository ..> AnnotationRecord
  AnnotationWorkRepository ..> TaskRun
  AnnotationWorkRepository ..> TaskRunCycle
```

### 交接處理器：`AnnotatorWorkRelease.release`

照 #766 design D8 的契約：在成員異動的交易與 session 裡跑、不 commit 也不 rollback、丟出的例外讓成員異動整筆 rollback（`TaskMemberService` 已處理）、不假設與其他處理器的先後。

1. `lapse.task_role != "annotator"`：直接回傳，不查詢。審核員那一側由審核的功能另登錄一個處理器；專案負責人沒有作業。
2. `lock_held_assignments(task_id, membership_id)`：`SELECT a.id FROM task_annotation_assignment a JOIN task_run r ON (r.task_id, r.id) = (a.task_id, a.task_run_id) JOIN task_run_cycle c ON c.id = r.task_run_cycle_id WHERE a.task_id = :task AND a.assignee_membership_id = :m AND c.closed_at IS NULL ORDER BY a.id FOR UPDATE OF a`。`ORDER BY a.id` 讓多列的上鎖順序固定，見 [§鎖的順序](#鎖的順序)。SQLAlchemy 的 `with_for_update(of=TaskAnnotationAssignment)` 在 SQLite 不產生子句；SQLite 由成員異動的寫入鎖序列化。
3. `abandon_drafts(task_id, membership_id, at)`：`UPDATE annotation_record SET status = 'abandoned', abandoned_at = :at WHERE task_id = :task AND author_membership_id = :m AND status = 'saved' AND run_id IN (未關閉週期的 run)`。
4. `release_unsubmitted(task_id, membership_id, at)`：`UPDATE task_annotation_assignment SET assignee_membership_id = NULL, updated_at = :at WHERE task_id = :task AND assignee_membership_id = :m AND task_run_id IN (未關閉週期的 run) AND NOT EXISTS (SELECT 1 FROM annotation_record ar WHERE ar.run_id = task_annotation_assignment.task_run_id AND ar.assignment_id = task_annotation_assignment.id AND ar.status = 'submitted')`。
5. 不寫歷程事件（八種動作沒有「已放棄」）、不寫稽核、不動 `task_membership.last_activity_at`。

**為什麼先鎖再寫**：PostgreSQL 的 READ COMMITTED 下，一個 `UPDATE` 等到列鎖之後只重新檢查被鎖那一列，`NOT EXISTS` 子查詢仍用語句開始時的快照；若標記員的提交剛好在等鎖期間 commit，第 4 步會把已提交的名額退回。先以第 2 步拿到名額的列鎖，第 3、4 步是新的語句、取新的快照，就看得到那筆提交。前提是之後的存草稿與提交（#777、#779）也先鎖同一個名額列，而且照 [§鎖的順序](#鎖的順序) 上鎖（SD-2）。

**範圍只到未關閉的週期**：已關閉的週期（退回草稿或正式標記完結）是歷史，交接不改它；週期關閉時那一輪還沒提交的作業怎麼處理，由寫發布與退回的 change 決定（SD-1）。

**停用與移除相同**：`lapse.kind` 不影響做法（03-03 §移除與停用的後果 表第 1、3 列）。作用範圍只有 `lapse.membership_id` 那一列成員資格，同一個人以審核員身分持有的那一列不受影響（03-03 第 7 條、S183）。

### 數字來源：`RecordedWorkload`

- `open_work(db, task_id, membership_ids)`：`membership_ids` 是空集合時不查詢、回空 dict；否則一個查詢 `SELECT a.assignee_membership_id, count(*) FROM task_annotation_assignment a JOIN task_run r … JOIN task_run_cycle c … WHERE a.task_id = :task AND a.assignee_membership_id IN (:ids) AND c.closed_at IS NULL AND NOT EXISTS (已提交紀錄) GROUP BY 1`。每個要求的 id 都在結果裡：`OpenWork(open_annotations=n or 0, pending_reviews=0, completed_reviews=0)`。
- `review_pools(db, task_id)`：`ReviewPools(0, 0, 0)`，不查詢。
- 「已排除」的名額還不存在（排除紀錄表由 #770 落地），#770 在同一個查詢加上「沒有排除紀錄」的條件。
- 只讀，走呼叫端的 session。成員清單（`overview`）只對審核員讀數字，所以成員清單上的數字不變；確認視窗（`impact`）的 `openAnnotations` 從此是真實值。

### 讀目前作答：`current_record`

`current_record` 是**標記員讀自己那一份作答的唯一出口**，不是所有讀取的出口：審核員在審核單位內讀受審者那一份、專案負責人在標記結果讀已提交的作答，照字典 §`annotation_record` 的讀取權限由 #780、#770 各自的讀取函式做。

`current_record(db, task_id, run_id, assignment_id, membership_id)` → `AnnotationWorkRepository.current_record`：`SELECT ar.* FROM annotation_record ar JOIN task_annotation_assignment a ON (a.task_id, a.task_run_id, a.id) = (ar.task_id, ar.run_id, ar.assignment_id) WHERE ar.task_id = :task AND ar.run_id = :run AND ar.assignment_id = :asg AND a.assignee_membership_id = :m AND ar.author_membership_id = :m AND ar.status <> 'abandoned'`。

- 呼叫端（#777 的工作區讀取、#779 的提交）先過授權，再以呼叫者在這個任務的標記員成員資格呼叫；本函式只負責「接手的人拿不到前任的那一份」。
- 部分唯一索引 `ix_annotation_record_run_assignment_not_abandoned` 保證至多一份；所以接手的人第一次存草稿是新增一列，不可能覆寫或延續前任的紀錄。
- `AnnotationRecordRow` 不帶 `note`（本專案不渲染）；不 JOIN 任何資料集或答案表。
- **之後的讀取路徑都要守的限制**（#770、#780、#781 與任何讀 `annotation_record` 的函式）：`status = 'abandoned'` 的紀錄**一律不回給接手的人**，也不得出現在以「這個名額目前的作答」為意義的回應裡。要讀已放棄的紀錄（03-03 §移除與停用的後果 第 3 條的「有限的追溯」），必須另寫一個只讀已放棄紀錄的函式，授權照 clarification Q8 由需要它的畫面（#770 標記結果、#781 操作紀錄）決定，不得放寬 `current_record` 或在既有讀取裡改掉 `<> 'abandoned'` 的條件。

### 狀態

標記紀錄的三個寫入狀態（「待標記」是推導值，沒有列）：

```mermaid
stateDiagram-v2
  [*] --> saved: 受派者第一次存草稿（#777）
  saved --> saved: 再存草稿（version + 1）
  saved --> submitted: 受派者提交（#779）
  saved --> abandoned: 受派者被停用或移除（本 change）或名額被重新指派（#770）
  submitted --> [*]: 保留，計入統計
  abandoned --> [*]: 保留原作者，接手的人讀不到
```

指派名額的受派者（沒有 `status` 欄，作業狀態是推導值）：

```mermaid
stateDiagram-v2
  state "已受派" as assigned
  state "未指派" as unassigned
  [*] --> assigned: 發布時建立（#768）
  assigned --> unassigned: 受派者停用或移除，而且沒有已提交紀錄（本 change）
  assigned --> assigned: 受派者提交（受派者保留）
  unassigned --> assigned: 專案負責人重新指派（#770）
  note right of unassigned
    重新啟用原受派者不會回到「已受派」
  end note
```

### 交易、並發與 session

- **交易邊界**：交接處理器在 `TaskMemberService.set_status`／`remove` 的交易裡跑，三個寫入與成員狀態的改變一起 commit 或一起 rollback。`RecordedWorkload` 與 `current_record` 只讀，走呼叫端的 session，不開交易。
- **session**：本 change 只用 API 的 async session（`get_db`）。`submission` 之後由 worker 以 sync session（`WorkerDatabase.session()`）推進，那是 #784 的事；model 兩邊共用，本 change 不寫 worker 程式。
- **並發**：同一個任務的成員異動已由 `lock_task` 序列化。標記員的存草稿、提交與交接之間的序列化靠名額列鎖（第 2 步與 SD-2）。SQLite 沒有列鎖，整個檔案的寫入鎖讓它們本來就一次一個。

### 鎖的順序

PostgreSQL 上，碰到標記作業資料的每一個寫入交易都**照同一個順序**拿列鎖，否則兩個交易各拿一半就會死結：

1. `task`（成員異動的 `lock_task`；不需要的交易跳過）
2. `task_membership`（成員異動的 `set_status`／`mark_removed`；存草稿與提交更新 `last_activity_at`）
3. `task_annotation_assignment`，一次多列時依 `id` 遞增（`ORDER BY id … FOR UPDATE`）
4. `annotation_record`

交接處理器照這個順序：成員異動先 1、再 2，處理器再 3（`lock_held_assignments` 依 `id` 排序）、再 4。之後的存草稿與提交（#777、#779）要更新受派者的 `last_activity_at`，就**必須先寫 `task_membership` 那一列、再鎖名額、最後寫紀錄**；若先鎖名額再更新成員資格，與交接處理器（已持有成員資格列、等名額列）互相等待就是死結。可以跳過某一層，不可以倒過來。這個契約同時寫進 `backend-modules.mdx` §已知限制，讓還沒讀本文件的 change 也看得到。

## 關鍵情境

三張圖對應 #766 移交的三條驗收標準。三條的 Given 要有「已提交」「未提交」的作業，而發布（#768）與提交（#779）都還沒有入口，所以驗收以服務層與整合測試直接寫入作業資料，再呼叫既有的成員管理端點（已確認：clarification Q10）。

### Scenario: 停用標記員保留已提交、退回未提交

移除（`DELETE /api/v1/tasks/{taskId}/task-memberships/{membershipId}`、`TaskMemberService.remove`）走同一段，差別只在 `mark_removed` 取代 `set_status`。

```mermaid
sequenceDiagram
  participant Client
  participant Auth as require_permission（task.members.manage）
  participant Router as update_task_membership_status
  participant Service as TaskMemberService
  participant W as TaskMemberWriteRepository
  participant H as AnnotatorWorkRelease
  participant R as AnnotationWorkRepository
  participant DB as 資料庫
  Client->>Auth: PUT /api/v1/tasks/{taskId}/task-membership-statuses/{membershipId}（status disabled）
  alt 沒有生效角色
    Auth-->>Client: 404 NOT_FOUND
  else 第 3 步不通過（審核員、標記員）
    Auth-->>Client: 403 PERMISSION_DENIED
  else 通過
    Auth->>Router: AccessGrant
    Router->>Service: set_status(grant, membership_id, disabled)
    Service->>W: lock_task(task, 呼叫者, now)
    alt 0 列
      Service-->>Client: 404／403（rollback）
    else 鎖到
      Service->>DB: 讀這一列成員資格（同一個任務、未移除）
      alt 讀不到
        Service-->>Client: 404 NOT_FOUND（rollback）
      else 已經是停用
        Service-->>Router: 那一列（rollback 鎖，不寫，不呼叫處理器）
      else 啟用中的標記員
        Service->>W: set_status(task, id, active, disabled)
        Service->>H: release(db, MembershipLapse(task, id, annotator, disabled, now))
        H->>R: lock_held_assignments(task, id)
        R->>DB: SELECT … FOR UPDATE（未關閉週期、受派給他的名額；SQLite 不加子句）
        H->>R: abandon_drafts(task, id, now)
        R->>DB: UPDATE annotation_record SET status = abandoned, abandoned_at WHERE 作者是他 AND status = saved
        H->>R: release_unsubmitted(task, id, now)
        R->>DB: UPDATE task_annotation_assignment SET assignee = NULL WHERE 受派給他 AND NOT EXISTS 已提交紀錄
        Note over R,DB: 已提交的那 1 筆：名額受派者與紀錄都不變；未提交的 2 筆：受派者改空值
        alt 處理器丟出例外
          Service-->>Client: 500（整筆 rollback，成員狀態、名額與紀錄都不變）
        else 正常
          Service->>DB: COMMIT
          Router-->>Client: 200 envelope（狀態為 disabled 的那一列）
        end
      end
    end
  end
```

### Scenario: 接手的人看不到前任的草稿

重新指派的入口屬 #770，本 change 沒有那個端點；這張圖的「呼叫端」是之後讀作答的端點（#777）與本 change 的整合測試（以直接更新名額的受派者模擬重新指派）。沒有 HTTP 回應，止於服務層回傳。

```mermaid
sequenceDiagram
  participant Caller as 呼叫端（#777 讀作答／本 change 的測試）
  participant S as current_record
  participant R as AnnotationWorkRepository
  participant DB as 資料庫
  Note over DB: 前提：前任被停用時，他的草稿已轉 abandoned（保留原作者）、名額受派者是空值；之後名額改派給接手的人
  Caller->>S: current_record(db, task, run, assignment, 接手者的成員資格)
  S->>R: current_record(task, run, assignment, 接手者)
  R->>DB: SELECT annotation_record JOIN task_annotation_assignment WHERE 受派者 = 接手者 AND 作者 = 接手者 AND status <> abandoned
  alt 接手者還沒存過
    R-->>S: None
    S-->>Caller: None（從空白開始；前任那份 abandoned 的紀錄不回）
  else 接手者已存過自己的草稿
    R-->>S: 他自己的那一份（部分唯一索引保證一個名額至多一份沒有放棄的）
    S-->>Caller: AnnotationRecordRow（作者是接手者）
  end
  Note over Caller,DB: 前任以自己的成員資格呼叫：名額已不受派給他 → None，也讀不回自己那份
```

### Scenario: 重新啟用不會自動取回作業

```mermaid
sequenceDiagram
  participant Client
  participant Auth as require_permission（task.members.manage）
  participant Router as update_task_membership_status
  participant Service as TaskMemberService
  participant W as TaskMemberWriteRepository
  participant DB as 資料庫
  Client->>Auth: PUT /api/v1/tasks/{taskId}/task-membership-statuses/{membershipId}（status active）
  alt 沒有生效角色
    Auth-->>Client: 404 NOT_FOUND
  else 第 3 步不通過
    Auth-->>Client: 403 PERMISSION_DENIED
  else 通過
    Auth->>Router: AccessGrant
    Router->>Service: set_status(grant, membership_id, active)
    Service->>W: lock_task(task, 呼叫者, now)
    alt 0 列
      Service-->>Client: 404／403（rollback）
    else 鎖到
      Service->>DB: 讀這一列成員資格
      alt 讀不到
        Service-->>Client: 404 NOT_FOUND（rollback）
      else 已經是啟用
        Service-->>Router: 那一列（不寫）
      else 停用中
        Service->>W: set_status(task, id, disabled, active)
        Note over Service,DB: 不呼叫任何交接處理器；task_annotation_assignment 與 annotation_record 都不寫：退回的名額受派者仍是空值，abandoned 的草稿仍是 abandoned
        Service->>DB: COMMIT
        Router-->>Client: 200 envelope（狀態為 active 的那一列）
      end
    end
  end
```

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`

| 節                    | 異動     | 摘要                                                                                                                                                                                                                    |
| :-------------------- | :------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| §預定模組與資料表歸屬 | 修改     | `task` 列的現況加「規劃中另有九張表、交接處理器與真實作業數」，未實作的表由 20 張改 11 張                                                                                                                               |
| §task 分層表          | 修改     | Models 列加一句指向 §標記作業資料                                                                                                                                                                                       |
| §03-03 成員管理       | 修改     | 「交接點」「數字從哪裡來」兩條、`member_lapse.py` 與 `workload.py` 兩列、Class 圖的 `NoWorkRecorded` 標「規劃中換成 `RecordedWorkload`」；Sequence 圖「停用一列成員並交給後續處理」的處理器迴圈改寫成標記員那一側的三步 |
| §標記作業資料         | 新增     | 九張表的 model、`work_states.py`、交接處理器、數字來源、`current_record`、答案隔離與還沒有的部分；分層表與 Class 圖                                                                                                     |
| §已知限制             | 修改     | 「成員停用或移除時的作業退回…」一列寫明標記員那一側由 §標記作業資料 接上；「引用登入狀態的判定只有預設實作」一列改寫成歷程事件表落地之後、還沒有寫入者的現況                                                            |
| §已知限制             | 新增一列 | 標記作業的鎖順序：`task` → `task_membership` → `task_annotation_assignment`（依 `id`）→ `annotation_record`，之後寫標記作業的 change 都要照做                                                                           |
| §標記作業資料         | 修改     | 約束一律明確命名、JSON 欄位的型別與 `none_as_null`、`current_record` 只是標記員讀自己作答的出口與之後讀取路徑的限制                                                                                                     |
| §決策紀錄             | 新增一列 | 2026-12-18 規劃列                                                                                                                                                                                                       |

## 資料模型異動

- 字典：`docs/diagrams/architecture/data-table-dictionary.mdx`（front matter、ER 圖說明、§六 開頭段、§`task_run_cycle`、§`task_sample_snapshot`、§`task_run`、§`task_run_item`、§`task_annotation_assignment`、§`submission`、§`run` 組的關聯與限制、§`annotation_record`、§`annotation_history_event`、§`annotation` 與 `review` 組的關聯與限制、附錄的限制條數、§待決 第 4 列、§決策紀錄）
- ER：`docs/diagrams/architecture/database-schema.er.json`（上述欄位的說明、`task_run_cycle`、`task_run_item`、`task_annotation_assignment`、`submission` 的表說明）
- `pnpm check:er` 已通過；張數、欄數與單欄 FK 數不變（48 張、407 欄、47 個），沒有新欄位；三個 JSON 欄的型別由 `json` 改成 `jsonb`（[§JSON 欄位](#json-欄位)），各約束的名稱見 [§約束命名](#約束命名)
- 「已落地」標記由 `dba` 在 migration 合併時加（已落地 21 張 → 30 張），ER 的 `meta.description` 同步

一個 Alembic revision（接在 `5fc62f3609c4` 之後），只有 `CREATE TABLE` 與 `CREATE INDEX`，不重建也不改任何既有表：

| 表                           | 異動 | 欄位／索引                                                                                                                                                                                                                                                                                                                                                      | 波及的表（依字典 FK 與被參照）                                                                                                                                                    | Alembic migration 可逆                              | SQLite 與 PostgreSQL 的差異                                                                            |
| :--------------------------- | :--- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------- | :----------------------------------------------------------------------------------------------------- |
| `task_run_cycle`             | 新表 | 11 欄照字典；唯一 `(task_id, id)`、`(task_id, cycle_no)`；**新增**部分唯一 `ix_task_run_cycle_task_id_open (task_id) WHERE closed_at IS NULL`；CHECK `cycle_no >= 1`、`closed_at` 與 `close_reason` 同時為空或同時非空、`close_reason` 限 `rejected`／`completed`；`rejection_reason` 伺服器預設 `''`；**`dataset_version_id` 不帶 FK**                         | 參照 `task`、`task_config_version`（複合）；被 `task_trial_round`、`task_sample_snapshot`、`task_run` 參照                                                                        | 可逆：downgrade 依反向順序 `DROP TABLE`；遺失全部列 | 部分索引兩邊都支援（`postgresql_where`、`sqlite_where` 同一個條件）                                    |
| `task_trial_round`           | 新表 | 13 欄照字典；唯一 `(task_id, id)`、`(task_run_cycle_id, round_no)`；CHECK `round_no >= 1`、`sampling_value >= 1`、第二回合起兩組摘要必填、`iaa_computation_status` 三值（預設 `pending`）                                                                                                                                                                       | 參照 `task_run_cycle`、`task_guideline_version`（複合）、`users`；被 `task_run` 參照                                                                                              | 同上                                                | —                                                                                                      |
| `task_sample_snapshot`       | 新表 | 11 欄照字典；`target_agreement_overrides` 預設 `{}`；CHECK `min_annotators >= 2`、`requested_sampling_value >= 1`（「試標非空、正式為空」改標應用層）                                                                                                                                                                                                           | 參照 `task_run_cycle`、`users`；被 `task_run` 參照（唯一）                                                                                                                        | 同上                                                | `target_agreement_overrides` 是 PostgreSQL `jsonb`、SQLite JSON 文字，見 [§JSON 欄位](#json-欄位)      |
| `task_run`                   | 新表 | 12 欄照字典；唯一 `(task_id, id)`、**新增**唯一 `(id, task_run_cycle_id)`、唯一 `sample_snapshot_id`、唯一 `(trial_round_id, publication_idempotency_key)`、部分唯一 `(task_id, publication_idempotency_key) WHERE run_type = 'official_run'`、部分唯一 `(task_id) WHERE run_type = 'official_run'`；CHECK `run_type` 兩值、正式標記沒有回合、`item_count >= 1` | 參照 `task_run_cycle`、`task_trial_round`、`task_guideline_version`（複合）、`task_sample_snapshot`、`users`；被 `task_run_item`、`task_annotation_assignment`、`submission` 參照 | 同上                                                | `trial_round_id` 為空時唯一 `(trial_round_id, key)` 兩邊都把 NULL 當不同值，所以正式標記另以部分唯一擋 |
| `task_run_item`              | 新表 | 4 欄照字典；PK `(task_run_id, dataset_item_id)`；唯一 `(task_run_cycle_id, dataset_item_id)`、`(task_run_id, list_position)`；**新增**複合 FK `(task_run_id, task_run_cycle_id)` → `task_run(id, task_run_cycle_id)` CASCADE；**`dataset_item_id` 不帶 FK**                                                                                                     | 參照 `task_run`；被 `task_annotation_assignment` 參照                                                                                                                             | 同上                                                | —                                                                                                      |
| `task_annotation_assignment` | 新表 | 8 欄照字典；唯一 `(task_id, task_run_id, id)`、`(task_run_id, dataset_item_id, slot_no)`；**新增**索引 `ix_task_annotation_assignment_task_id_assignee (task_id, assignee_membership_id)`；CHECK `slot_no >= 1`                                                                                                                                                 | 參照 `task_run`（複合）、`task_run_item`（複合）、`task_membership`（複合）；被 `annotation_record`、`annotation_history_event` 參照（之後還有 review 組、排除紀錄）              | 同上                                                | PostgreSQL 不會自動替 FK 欄建索引，交接與作業數的查詢靠這個索引                                        |
| `submission`                 | 新表 | 12 欄照字典；唯一 `(task_id, id)`、`(task_run_id, idempotency_key)`；CHECK `status` 四值（預設 `pending`）、`failed` 要有 `failure_code`、`done`／`failed` 要有 `finished_at`                                                                                                                                                                                   | 參照 `task_run`、`task_membership`（都複合）；目前沒有被參照                                                                                                                      | 同上                                                | —                                                                                                      |
| `annotation_record`          | 新表 | 10 個識別碼（12 欄）照字典；**新增**部分唯一 `ix_annotation_record_run_assignment_not_abandoned (run_id, assignment_id) WHERE status <> 'abandoned'`、索引 `ix_annotation_record_task_id_author_status (task_id, author_membership_id, status)`；CHECK `version >= 1`、`status` 三值、`submitted` 要有 `submitted_at`、`abandoned` 要有 `abandoned_at`          | 參照 `task_annotation_assignment`、`task_membership`（都複合）；被 `annotation_history_event.annotation_record_id` 指（字典沒有 FK，照字典不加）                                  | 同上                                                | 部分索引同上                                                                                           |
| `annotation_history_event`   | 新表 | 19 欄照字典；唯一 `(run_id, assignment_id, event_no)`；索引 `occurred_at`；CHECK `event_no >= 1`、`action` 八值、改答案的三種 action 要有 `result_snapshot`、四個來源欄至多一個非空、`started_at` 與 `lead_time_ms` 成對、`lead_time_ms >= 0`；`account_session_id` FK → `account_session.id` RESTRICT                                                          | 參照 `task_annotation_assignment`、`task_membership`（都複合）、`account_session`；三個來源欄指向還沒落地的 review 組表，照字典不設 FK                                            | 同上                                                | —                                                                                                      |

**兩欄先不帶 FK**（clarification Q3 已確認）：`task_run_cycle.dataset_version_id` 與 `task_run_item.dataset_item_id` 指向 `dataset` 組，那組還沒有表。三個做法比較：

| 做法                                                                 | 問題                                                                                                                                                                                                                                                                                                                                                                             |
| :------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 先落 `dataset_version`、`dataset_item` 的最小骨架                    | 要連帶 `dataset`、`dataset_import_batch` 才接得上（`dataset_item` 的父表鏈），等於替 `dataset` 模組（#737）先定一半結構，而它的設計還沒做；也違反「每張表只屬一個模組、由該模組的 change 落地」                                                                                                                                                                                  |
| 兩欄可空                                                             | `dataset_item_id` 是 `task_run_item` 的主鍵之一、也是 `task_annotation_assignment` 複合 FK 的一部分，不能可空                                                                                                                                                                                                                                                                    |
| **`NOT NULL`、不帶 FK，FK 由 `dataset` 組的 migration 補上**（採用） | 只差「這個 ID 存在」那一道 DB 保證；在那之前由寫入者（#768 的發布）經 `dataset` 的 service 確認。PostgreSQL 補 FK 是 `ALTER TABLE … ADD CONSTRAINT`（會驗既有列，有孤兒列就失敗、不會靜默）；SQLite 要重建這兩張表，比照 `be8c6af4c475` 只在兩張表沒有列時執行、有列就停下說明。發布必須綁一個已定版的資料集版本，`dataset` 組沒有表就發布不了，所以實際上補 FK 時這兩張表是空的 |

**不隨這一批落地的**：`task.current_run_cycle_id`（字典寫「由發布的 migration 補上」；在 SQLite 加延後複合 FK 要重建 `task`，留給 #768 決定是否需要，SD-3）、`task_trial_iaa_result`（#784 寫）、`task_annotation_exclusion`（#770）、`review` 組六張（#780、#781）。

**模型與測試的連動**（給 `dba` 與 `backend-developer`）：九張表加進 `tests/support/db_comments.py` 的 `LANDED_TABLES`，每張表與每欄都要有註解；`work_states.py` 推出的 CHECK 文字要與 migration 的字面相同，`tests/unit/test_check_constraints_match_migrations.py` 加這幾組；migration 的 CHECK 條件寫成模組層常數，比照 `5fc62f3609c4`。

### 約束命名

`app/core/db.py` 的 `NAMING_CONVENTION` 只用第一欄（`column_0`）組名字，這九張表有好幾組會撞名，例如 `task_run` 的兩個部分唯一都會變成 `ix_task_run_task_id`、`task_run_item` 指向 `task_run` 的單欄與複合 FK 都會變成 `fk_task_run_item_task_run_id_task_run`、`task_run_cycle` 的 `(task_id, id)` 與 `(task_id, cycle_no)` 都會變成 `uq_task_run_cycle_task_id`。所以：

- **每一個唯一、部分唯一、索引與複合 FK 都在 model 上給明確的完整名稱**（`UniqueConstraint(..., name="uq_…")`、`Index("ix_…", ...)`、`ForeignKeyConstraint(..., name="fk_…")`），做法同 `models/config_versions.py` 的 `uq_task_config_version_task_id_id` 與 `models/memberships.py` 的 `ix_task_membership_task_user_role_not_removed`；明確的名稱不經命名規則改寫。
- **CHECK** 照既有 model 傳短名（`CheckConstraint(..., name="cycle_no_positive")`），命名規則 `ck_%(table_name)s_%(constraint_name)s` 補上表名；下表寫的是補完之後的實際名稱。
- **單欄 FK** 也明確命名（下表），不靠命名規則，避免之後同一欄再多一個 FK 時撞名。
- 每個名稱都不超過 63 個字元（PostgreSQL 超過會靜默截斷）；最長的是 `ck_task_sample_snapshot_requested_sampling_value_positive`（57）。migration 以 `op.f("…")` 寫同一個名稱。

| 表                           | 種類     | 名稱                                                        | 內容                                                                                          |
| :--------------------------- | :------- | :---------------------------------------------------------- | :-------------------------------------------------------------------------------------------- |
| `task_run_cycle`             | PK       | `pk_task_run_cycle`                                         | `id`                                                                                          |
|                              | 唯一     | `uq_task_run_cycle_task_id_id`                              | `(task_id, id)`，複合 FK 父鍵                                                                 |
|                              | 唯一     | `uq_task_run_cycle_task_id_cycle_no`                        | `(task_id, cycle_no)`                                                                         |
|                              | 部分唯一 | `ix_task_run_cycle_task_id_open`                            | `(task_id) WHERE closed_at IS NULL`                                                           |
|                              | FK       | `fk_task_run_cycle_task_id_task`                            | `task_id` → `task.id`                                                                         |
|                              | 複合 FK  | `fk_task_run_cycle_config_version`                          | `(task_id, config_version_id)` → `task_config_version(task_id, id)`                           |
|                              | CHECK    | `ck_task_run_cycle_cycle_no_positive`                       | `cycle_no >= 1`                                                                               |
|                              | CHECK    | `ck_task_run_cycle_closed_pair`                             | `closed_at` 與 `close_reason` 同時為空或同時非空                                              |
|                              | CHECK    | `ck_task_run_cycle_close_reason_allowed`                    | `close_reason IS NULL OR close_reason IN ('rejected', 'completed')`                           |
| `task_trial_round`           | PK       | `pk_task_trial_round`                                       | `id`                                                                                          |
|                              | 唯一     | `uq_task_trial_round_task_id_id`                            | `(task_id, id)`                                                                               |
|                              | 唯一     | `uq_task_trial_round_cycle_id_round_no`                     | `(task_run_cycle_id, round_no)`                                                               |
|                              | 複合 FK  | `fk_task_trial_round_task_run_cycle`                        | `(task_id, task_run_cycle_id)` → `task_run_cycle(task_id, id)`                                |
|                              | 複合 FK  | `fk_task_trial_round_guideline_version`                     | `(task_id, guideline_version_id)` → `task_guideline_version(task_id, id)`                     |
|                              | FK       | `fk_task_trial_round_created_by_user_id_users`              | `created_by_user_id` → `users.id`                                                             |
|                              | CHECK    | `ck_task_trial_round_round_no_positive`                     | `round_no >= 1`                                                                               |
|                              | CHECK    | `ck_task_trial_round_sampling_value_positive`               | `sampling_value >= 1`                                                                         |
|                              | CHECK    | `ck_task_trial_round_prior_findings_required`               | `round_no = 1 OR prior_round_findings IS NOT NULL`                                            |
|                              | CHECK    | `ck_task_trial_round_guideline_change_required`             | `round_no = 1 OR guideline_change_summary IS NOT NULL OR no_change_reason IS NOT NULL`        |
|                              | CHECK    | `ck_task_trial_round_iaa_status_allowed`                    | `iaa_computation_status IN ('pending', 'done', 'failed')`                                     |
| `task_sample_snapshot`       | PK       | `pk_task_sample_snapshot`                                   | `id`                                                                                          |
|                              | FK       | `fk_task_sample_snapshot_task_run_cycle_id_task_run_cycle`  | `task_run_cycle_id` → `task_run_cycle.id`                                                     |
|                              | FK       | `fk_task_sample_snapshot_locked_by_user_id_users`           | `locked_by_user_id` → `users.id`                                                              |
|                              | CHECK    | `ck_task_sample_snapshot_requested_sampling_value_positive` | `requested_sampling_value IS NULL OR requested_sampling_value >= 1`（57）                     |
|                              | CHECK    | `ck_task_sample_snapshot_min_annotators_minimum`            | `min_annotators >= 2`                                                                         |
| `task_run`                   | PK       | `pk_task_run`                                               | `id`                                                                                          |
|                              | 唯一     | `uq_task_run_task_id_id`                                    | `(task_id, id)`                                                                               |
|                              | 唯一     | `uq_task_run_id_cycle_id`                                   | `(id, task_run_cycle_id)`，`task_run_item` 複合 FK 的父鍵                                     |
|                              | 唯一     | `uq_task_run_sample_snapshot_id`                            | `sample_snapshot_id`                                                                          |
|                              | 唯一     | `uq_task_run_trial_round_id_publication_key`                | `(trial_round_id, publication_idempotency_key)`                                               |
|                              | 部分唯一 | `ix_task_run_task_id_official_publication_key`              | `(task_id, publication_idempotency_key) WHERE run_type = 'official_run'`                      |
|                              | 部分唯一 | `ix_task_run_task_id_official`                              | `(task_id) WHERE run_type = 'official_run'`                                                   |
|                              | 複合 FK  | `fk_task_run_task_run_cycle`                                | `(task_id, task_run_cycle_id)` → `task_run_cycle(task_id, id)`                                |
|                              | 複合 FK  | `fk_task_run_task_trial_round`                              | `(task_id, trial_round_id)` → `task_trial_round(task_id, id)`                                 |
|                              | 複合 FK  | `fk_task_run_guideline_version`                             | `(task_id, guideline_version_id)` → `task_guideline_version(task_id, id)`                     |
|                              | FK       | `fk_task_run_sample_snapshot_id_task_sample_snapshot`       | `sample_snapshot_id` → `task_sample_snapshot.id`                                              |
|                              | FK       | `fk_task_run_created_by_user_id_users`                      | `created_by_user_id` → `users.id`                                                             |
|                              | CHECK    | `ck_task_run_run_type_allowed`                              | `run_type IN ('dry_run', 'official_run')`                                                     |
|                              | CHECK    | `ck_task_run_official_without_round`                        | `run_type <> 'official_run' OR trial_round_id IS NULL`                                        |
|                              | CHECK    | `ck_task_run_item_count_positive`                           | `item_count >= 1`                                                                             |
| `task_run_item`              | PK       | `pk_task_run_item`                                          | `(task_run_id, dataset_item_id)`                                                              |
|                              | 唯一     | `uq_task_run_item_cycle_id_dataset_item_id`                 | `(task_run_cycle_id, dataset_item_id)`                                                        |
|                              | 唯一     | `uq_task_run_item_run_id_list_position`                     | `(task_run_id, list_position)`                                                                |
|                              | FK       | `fk_task_run_item_task_run_id_task_run`                     | `task_run_id` → `task_run.id`，CASCADE                                                        |
|                              | 複合 FK  | `fk_task_run_item_task_run_cycle`                           | `(task_run_id, task_run_cycle_id)` → `task_run(id, task_run_cycle_id)`，CASCADE               |
|                              | CHECK    | `ck_task_run_item_list_position_positive`                   | `list_position >= 1`                                                                          |
| `task_annotation_assignment` | PK       | `pk_task_annotation_assignment`                             | `id`                                                                                          |
|                              | 唯一     | `uq_task_annotation_assignment_task_id_run_id_id`           | `(task_id, task_run_id, id)`，標記與審核組的三欄父鍵                                          |
|                              | 唯一     | `uq_task_annotation_assignment_run_id_item_id_slot_no`      | `(task_run_id, dataset_item_id, slot_no)`                                                     |
|                              | 索引     | `ix_task_annotation_assignment_task_id_assignee`            | `(task_id, assignee_membership_id)`                                                           |
|                              | 複合 FK  | `fk_task_annotation_assignment_task_run`                    | `(task_id, task_run_id)` → `task_run(task_id, id)`                                            |
|                              | 複合 FK  | `fk_task_annotation_assignment_task_run_item`               | `(task_run_id, dataset_item_id)` → `task_run_item(task_run_id, dataset_item_id)`              |
|                              | 複合 FK  | `fk_task_annotation_assignment_assignee`                    | `(task_id, assignee_membership_id)` → `task_membership(task_id, id)`                          |
|                              | CHECK    | `ck_task_annotation_assignment_slot_no_positive`            | `slot_no >= 1`                                                                                |
| `submission`                 | PK       | `pk_submission`                                             | `id`                                                                                          |
|                              | 唯一     | `uq_submission_task_id_id`                                  | `(task_id, id)`                                                                               |
|                              | 唯一     | `uq_submission_task_run_id_idempotency_key`                 | `(task_run_id, idempotency_key)`                                                              |
|                              | 複合 FK  | `fk_submission_task_run`                                    | `(task_id, task_run_id)` → `task_run(task_id, id)`                                            |
|                              | 複合 FK  | `fk_submission_submitted_by_membership`                     | `(task_id, submitted_by_membership_id)` → `task_membership(task_id, id)`                      |
|                              | CHECK    | `ck_submission_status_allowed`                              | `status IN ('pending', 'running', 'done', 'failed')`                                          |
|                              | CHECK    | `ck_submission_failed_has_code`                             | `status <> 'failed' OR failure_code IS NOT NULL`                                              |
|                              | CHECK    | `ck_submission_finished_has_time`                           | `status NOT IN ('done', 'failed') OR finished_at IS NOT NULL`                                 |
| `annotation_record`          | PK       | `pk_annotation_record`                                      | `id`                                                                                          |
|                              | 部分唯一 | `ix_annotation_record_run_assignment_not_abandoned`         | `(run_id, assignment_id) WHERE status <> 'abandoned'`                                         |
|                              | 索引     | `ix_annotation_record_task_id_author_status`                | `(task_id, author_membership_id, status)`                                                     |
|                              | 複合 FK  | `fk_annotation_record_assignment`                           | `(task_id, run_id, assignment_id)` → `task_annotation_assignment(task_id, task_run_id, id)`   |
|                              | 複合 FK  | `fk_annotation_record_author_membership`                    | `(task_id, author_membership_id)` → `task_membership(task_id, id)`                            |
|                              | CHECK    | `ck_annotation_record_version_positive`                     | `version >= 1`                                                                                |
|                              | CHECK    | `ck_annotation_record_status_allowed`                       | `status IN ('saved', 'submitted', 'abandoned')`                                               |
|                              | CHECK    | `ck_annotation_record_submitted_has_time`                   | `status <> 'submitted' OR submitted_at IS NOT NULL`                                           |
|                              | CHECK    | `ck_annotation_record_abandoned_has_time`                   | `status <> 'abandoned' OR abandoned_at IS NOT NULL`                                           |
| `annotation_history_event`   | PK       | `pk_annotation_history_event`                               | `id`                                                                                          |
|                              | 唯一     | `uq_annotation_history_event_run_assignment_event_no`       | `(run_id, assignment_id, event_no)`                                                           |
|                              | 索引     | `ix_annotation_history_event_occurred_at`                   | `occurred_at`                                                                                 |
|                              | 複合 FK  | `fk_annotation_history_event_assignment`                    | `(task_id, run_id, assignment_id)` → `task_annotation_assignment(task_id, task_run_id, id)`   |
|                              | 複合 FK  | `fk_annotation_history_event_actor_membership`              | `(task_id, actor_membership_id)` → `task_membership(task_id, id)`                             |
|                              | FK       | `fk_annotation_history_event_account_session`               | `account_session_id` → `account_session.id`（命名規則會產生 62 字元的名稱，改用這個短名）     |
|                              | CHECK    | `ck_annotation_history_event_event_no_positive`             | `event_no >= 1`                                                                               |
|                              | CHECK    | `ck_annotation_history_event_action_allowed`                | `action` 八值                                                                                 |
|                              | CHECK    | `ck_annotation_history_event_snapshot_for_answer_changes`   | `action NOT IN ('submitted', 'modified', 'adjudicated') OR result_snapshot IS NOT NULL`（54） |
|                              | CHECK    | `ck_annotation_history_event_one_source_at_most`            | 四個來源欄至多一個非空                                                                        |
|                              | CHECK    | `ck_annotation_history_event_lead_time_pair`                | `started_at` 與 `lead_time_ms` 同時為空或同時非空                                             |
|                              | CHECK    | `ck_annotation_history_event_lead_time_nonnegative`         | `lead_time_ms IS NULL OR lead_time_ms >= 0`                                                   |

FK 的刪除行為照字典：除了 `task_run_item` 指向 `task_run` 的兩個是 CASCADE，其餘都是 RESTRICT。實作加一個單元測試：讀 `Base.metadata` 裡這九張表的每一個約束與索引，斷言名稱都有、彼此不重複、長度不超過 63。

### JSON 欄位

| 欄                                                | 可空                | 型別                                                                           | `None` 怎麼存                                                                                                |
| :------------------------------------------------ | :------------------ | :----------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------- |
| `task_sample_snapshot.target_agreement_overrides` | NOT NULL，預設 `{}` | `JSON(none_as_null=True).with_variant(JSONB(none_as_null=True), "postgresql")` | SQL `NULL`，被 NOT NULL 擋下                                                                                 |
| `annotation_record.answer_payload`                | NOT NULL            | 同上                                                                           | SQL `NULL`，被 NOT NULL 擋下                                                                                 |
| `annotation_history_event.result_snapshot`        | 可空                | 同上                                                                           | SQL `NULL`，所以 `ck_annotation_history_event_snapshot_for_answer_changes` 擋得住「改答案的事件傳了 `None`」 |

- **`none_as_null=True` 三欄都加**：SQLAlchemy 的 `JSON` 預設把 Python `None` 存成 JSON 的 `null` 字面值，那是非空的 SQL 值，NOT NULL 與「必須有快照」的 CHECK 都擋不住；加上之後 `None` 一律是 SQL `NULL`（做法同 `app/core/audit.py` 的 `pii_values`）。
- **NOT NULL 的兩欄不接受 JSON `null`**：應用層不寫 `JSON.NULL`；兩欄的形狀（`answer_payload` 是帶 `outputs[]` 的物件、`target_agreement_overrides` 是物件）由寫入前的 Pydantic 驗證保證。不加檢查 JSON 型別的 CHECK：PostgreSQL 的 `jsonb_typeof` 與 SQLite 的 `json_type` 寫法不同，一個 CHECK 寫不出兩邊同義的條件。
- **`jsonb` 而不是 `json`**：`task` 組已落地的 JSON 欄（`task_config_version.config_payload`、`task_guideline_version` 兩組附件、`task.reset_setting_keys`）都用 `JSON().with_variant(JSONB(), "postgresql")`，同一個模組用同一種；`jsonb` 也讓之後依內容查詢或建索引不必再改型別。字典與 ER 的這三欄型別同步改成 `jsonb`（Lite 層是 JSON 文字）。

## 給使用者的介面說明

本次無共用元件異動。

## 權限檢查點

| 位置                                                                            | 檢查                                                                                                                                                                      | 誰                              |
| :------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :------------------------------ |
| `updateTaskMembershipStatus`、`deleteTaskMembership`、`getTaskMembershipImpact` | 沿用 `require_permission(task.members.manage)`：第 1 步登入、第 2 步生效中的任務成員身分（沒有回 `404`）、第 3 步矩陣格（PRD 上限只有專案負責人，審核員與標記員回 `403`） | 不變；本 change 不改授權        |
| `AnnotatorWorkRelease.release`                                                  | 沒有自己的授權：只在上述端點通過、`TaskMemberService` 鎖到任務之後被呼叫；只動 `lapse.membership_id` 那一列成員資格持有的名額與紀錄                                       | 系統（03-03 §移除與停用的後果） |
| `current_record`                                                                | 不做授權，只做「是不是目前受派者本人」的資料條件；呼叫它的端點（#777、#779）自己掛授權                                                                                    | —                               |

**權限上限**：沒有新的角色或格，沒有超出 PRD §權限矩陣。「停用、移除時系統退回作業」屬 03 任務詳情 `E`（專案負責人）觸發的系統後果。

**欄位遮蔽與測試集答案隔離（Hard Rule 6）**：

- 九張表都沒有標準答案或測試集辨識資訊：`annotation_record.answer_payload` 是標記員自己的作答，`submission` 只記評分工作跑到哪，不存答案也不存結果，`task_sample_snapshot.selection_manifest_ref` 只含公開項目的 UUID（字典）。
- 本 change 唯一會回到前端的數字是確認視窗的 `openAnnotations`（一個整數），只給專案負責人。
- 「接手的人看不到前任」在資料層由兩件事成立：前任的草稿在交接時轉 `abandoned`；`current_record` 只回目前受派者本人、沒有放棄的紀錄。負向測試：停用 → 改派 → 以接手者呼叫 `current_record` 得 `None`；以前任呼叫也得 `None`。
- 本 change 的查詢都不 JOIN `dataset_item_private`（那張表還不存在）。

**設定驅動（Hard Rule 5）**：交接只依任務角色分流，不依任務類型；`answer_payload` 是 JSON，八種輸出類型不各建欄位或分支；`HISTORY_ACTIONS` 是規格定的固定集合，與任務類型無關。

## 工作假設與 system-analysis 待決的處理

| 待決                               | 本設計的寫法                                                                                                                                                  | 狀態                                                           | 定案不同時後端要改什麼                                                                                                            |
| :--------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------ | :------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------- |
| 1 submission 指哪一個（A1）        | `submission` 照字典是「一次背景評分工作」；五維定址與「已放棄」落在 `task_annotation_assignment` 加 `annotation_record`（加回合、執行、成員資格）             | 已確認（Q1）                                                   | 選 (b)：另建「提交紀錄」表，`annotation_record` 與交接處理器改指向它，字典 §六、§七 重寫                                          |
| 2 五維定址算不算滿足（A1）         | 角色由 `author_membership_id` 指向的成員資格帶出、標記階段由 `task_run.run_type` 帶出、審核員維在審核組的表（`reviewer_membership_id`）；標記員紀錄沒有佔位值 | 已確認（Q2）                                                   | 要另存角色、階段欄或佔位值：`annotation_record` 加欄，字典與 migration 跟著改                                                     |
| 3 父表鏈與資料集（A2）             | 落發布與執行組五張；`dataset` 組不落，兩個 FK 由 `dataset` 的 migration 補上（[§資料模型異動](#資料模型異動)）；#737 是否排到 #768 之前不影響本 change 的結構 | 已確認（Q3；#737 與 #768 的先後在 #768 移到 Ready 前處理）     | 選 (a)：本 change 要先落 `dataset` 組的骨架並加 FK                                                                                |
| 4 落地哪些表（A2）                 | 九張；排除紀錄、試標 IAA 結果與 review 組六張留給 #770、#784、#780、#781                                                                                      | 已確認（Q4）                                                   | 多落哪張就多一個 `CREATE TABLE`；作業數加「沒有排除紀錄」的條件                                                                   |
| 5 待審單位的指派審核員             | 不在本 change（#780）；本設計不加欄位                                                                                                                         | 已確認（Q5）                                                   | #780 決定加欄或推導                                                                                                               |
| 6 作業數算到哪（A3）               | 只有 `open_annotations` 讀真實資料；審核負荷與三個池子維持 0（#780、#781）                                                                                    | 已確認（Q6）                                                   | 一次算齊：`RecordedWorkload` 要讀 review 組，表也要先落                                                                           |
| 7 已提交的名額要不要清受派者（A3） | 不清：已提交的名額保留受派者，只有還沒有已提交紀錄的名額改空值                                                                                                | 已確認（Q7）                                                   | 也清：`release_unsubmitted` 拿掉 `NOT EXISTS`，作業狀態的推導順序（已完成先於未指派）讓畫面不變，但 #770 的未指派清單要排除已完成 |
| 8 已放棄草稿誰能讀                 | 本 change 沒有讀它的入口；`current_record` 對任何人都不回 `abandoned` 的紀錄                                                                                  | 已確認（Q8）                                                   | 開放給專案負責人：#770 或 #781 另寫一個讀已放棄紀錄的函式，不經 `current_record`                                                  |
| 9 評分工作的觸發成員               | 照字典 `submitted_by_membership_id NOT NULL`；寫入者改照 ADR-003 D14（定稿時系統建立）；觸發成員記誰與人工重送列字典 §待決 第 4 列                            | 已確認（Q9）                                                   | 系統觸發、不記成員：欄改可空（migration 尚未部署前改本 revision）                                                                 |
| 10 S179–S181 怎麼驗（A3）          | 服務層與整合測試直接寫入作業資料，呼叫既有的成員管理端點與 `current_record` 驗完三條，ledger 結清                                                             | 已確認（Q10）                                                  | 只驗資料面、再移交：ledger 維持 partial，指向 #768 或 #770                                                                        |
| 11 04-01 入口不列評分工作          | 不影響後端；字典的收錄原則已寫明它沒有規格條文                                                                                                                | 已確認（P1：不改 04-01）                                       | —                                                                                                                                 |
| 12 03-03 補業務流程                | 不影響後端                                                                                                                                                    | 已確認（clarification 另記：不改規格，列進 PR 的待維護者確認） | —                                                                                                                                 |
| M3 `abandoned_at` 的寫入時機       | 字典已照 03-03 第 13 條改成停用、移除或重新指派都寫                                                                                                           | 已改（字典）                                                   | —                                                                                                                                 |
| M4 字典張數不一致                  | front matter 與 ER 圖說明改為 48 張、407 欄                                                                                                                   | 已改（字典）                                                   | —                                                                                                                                 |
| M5 評分工作的建立者                | 字典寫入者改照 ADR-003 D14                                                                                                                                    | 已改（字典）                                                   | —                                                                                                                                 |

## 技術待決問題

| #    | 問題                                                                                                                                                | 建議                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | 狀態             |
| :--- | :-------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------- |
| SD-1 | 週期關閉（退回草稿、正式標記完結）時，那一輪還沒提交的名額與草稿要不要處理；本 change 的交接只動未關閉週期                                          | 由 #768 在關閉週期的交易裡決定（例如草稿一併轉 `abandoned`）；交接處理器與作業數都只看 `closed_at IS NULL` 的週期                                                                                                                                                                                                                                                                                                                                                           | 交給 #768        |
| SD-2 | 存草稿與提交要和交接序列化，而且不能死結                                                                                                            | #777、#779 照 [§鎖的順序](#鎖的順序)：先更新自己那一列 `task_membership.last_activity_at`，再 `SELECT … FROM task_annotation_assignment WHERE id AND assignee_membership_id = 呼叫者 FOR UPDATE`，鎖不到（受派者已改）就拒絕，最後寫 `annotation_record`。這樣交接與提交誰先都不會讓已提交的名額被退回、也不會讓退回後還寫得進草稿；全域順序 `task` → `task_membership` → `task_annotation_assignment`（依 `id`）→ `annotation_record` 記在 `backend-modules.mdx` §已知限制 | 交給 #777、#779  |
| SD-3 | `task.current_run_cycle_id` 要不要落                                                                                                                | 「目前週期」可由 `task_run_cycle` 的部分唯一（至多一輪沒關掉）查出；#768 若仍要這一欄，SQLite 加延後複合 FK 要重建 `task`，需比照 `be8c6af4c475` 的空表檢查或另想做法                                                                                                                                                                                                                                                                                                       | 交給 #768        |
| SD-4 | `task_sample_snapshot.target_agreement_overrides` 要快照 `task.target_agreement_overrides`，而那一欄還沒落地                                        | 發布時先寫 `{}`，指標與門檻登錄（#1115）落地後改成快照任務的值                                                                                                                                                                                                                                                                                                                                                                                                              | 交給 #768、#1115 |
| SD-5 | `annotation_history_event` 指向 `account_session`（RESTRICT），而 `account` 的 13 個月清除用的 `SessionReferenceChecker` 還是 `NoSessionReferences` | 本 change 沒有寫歷程的路徑，表是空的，清除不會撞到；第一個寫歷程事件的 change（#777 起）實作並接上 checker（`backend-modules.mdx` §已知限制 已記）                                                                                                                                                                                                                                                                                                                          | 交給 #777        |
| SD-6 | 作業數的查詢量                                                                                                                                      | 一個任務一次 `GROUP BY`，靠 `(task_id, assignee_membership_id)` 索引與 `annotation_record` 的 `(run_id, assignment_id)` 部分唯一索引；確認視窗一次只問一個成員                                                                                                                                                                                                                                                                                                              | 不需處理         |
