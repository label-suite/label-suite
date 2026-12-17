# System Design

本文件是 change `submission-tables`（issue #772）的後端設計。脈絡基準是同目錄的 `system-analysis.md`；它的 12 個待決問題還沒經 clarification，本設計依主 agent 給的三個工作假設（A1、A2、A3）先畫，逐條標「待 clarification 確認」，對照見 [§工作假設與 system-analysis 待決的處理](#工作假設與-system-analysis-待決的處理)。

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
| Service    | `service/annotation_work.py` 的 `current_record`                                                                                                                                                                                                                                                                                               | 新增                          | 讀作答紀錄的唯一出口：只回「目前受派者本人、沒有放棄」的那一份，接手的人讀不到前任（S180、Hard Rule 6）                                                                                                                                                                                                  |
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
2. `lock_held_assignments(task_id, membership_id)`：`SELECT a.id FROM task_annotation_assignment a JOIN task_run r ON (r.task_id, r.id) = (a.task_id, a.task_run_id) JOIN task_run_cycle c ON c.id = r.task_run_cycle_id WHERE a.task_id = :task AND a.assignee_membership_id = :m AND c.closed_at IS NULL FOR UPDATE OF a`。SQLAlchemy 的 `with_for_update(of=TaskAnnotationAssignment)` 在 SQLite 不產生子句；SQLite 由成員異動的寫入鎖序列化。
3. `abandon_drafts(task_id, membership_id, at)`：`UPDATE annotation_record SET status = 'abandoned', abandoned_at = :at WHERE task_id = :task AND author_membership_id = :m AND status = 'saved' AND run_id IN (未關閉週期的 run)`。
4. `release_unsubmitted(task_id, membership_id, at)`：`UPDATE task_annotation_assignment SET assignee_membership_id = NULL, updated_at = :at WHERE task_id = :task AND assignee_membership_id = :m AND task_run_id IN (未關閉週期的 run) AND NOT EXISTS (SELECT 1 FROM annotation_record ar WHERE ar.run_id = task_annotation_assignment.task_run_id AND ar.assignment_id = task_annotation_assignment.id AND ar.status = 'submitted')`。
5. 不寫歷程事件（八種動作沒有「已放棄」）、不寫稽核、不動 `task_membership.last_activity_at`。

**為什麼先鎖再寫**：PostgreSQL 的 READ COMMITTED 下，一個 `UPDATE` 等到列鎖之後只重新檢查被鎖那一列，`NOT EXISTS` 子查詢仍用語句開始時的快照；若標記員的提交剛好在等鎖期間 commit，第 4 步會把已提交的名額退回。先以第 2 步拿到名額的列鎖，第 3、4 步是新的語句、取新的快照，就看得到那筆提交。前提是之後的存草稿與提交（#777、#779）也先鎖同一個名額列，見 [§技術待決問題](#技術待決問題) SD-2。

**範圍只到未關閉的週期**：已關閉的週期（退回草稿或正式標記完結）是歷史，交接不改它；週期關閉時那一輪還沒提交的作業怎麼處理，由寫發布與退回的 change 決定（SD-1）。

**停用與移除相同**：`lapse.kind` 不影響做法（03-03 §移除與停用的後果 表第 1、3 列）。作用範圍只有 `lapse.membership_id` 那一列成員資格，同一個人以審核員身分持有的那一列不受影響（03-03 第 7 條、S183）。

### 數字來源：`RecordedWorkload`

- `open_work(db, task_id, membership_ids)`：`membership_ids` 是空集合時不查詢、回空 dict；否則一個查詢 `SELECT a.assignee_membership_id, count(*) FROM task_annotation_assignment a JOIN task_run r … JOIN task_run_cycle c … WHERE a.task_id = :task AND a.assignee_membership_id IN (:ids) AND c.closed_at IS NULL AND NOT EXISTS (已提交紀錄) GROUP BY 1`。每個要求的 id 都在結果裡：`OpenWork(open_annotations=n or 0, pending_reviews=0, completed_reviews=0)`。
- `review_pools(db, task_id)`：`ReviewPools(0, 0, 0)`，不查詢。
- 「已排除」的名額還不存在（排除紀錄表由 #770 落地），#770 在同一個查詢加上「沒有排除紀錄」的條件。
- 只讀，走呼叫端的 session。成員清單（`overview`）只對審核員讀數字，所以成員清單上的數字不變；確認視窗（`impact`）的 `openAnnotations` 從此是真實值。

### 讀目前作答：`current_record`

`current_record(db, task_id, run_id, assignment_id, membership_id)` → `AnnotationWorkRepository.current_record`：`SELECT ar.* FROM annotation_record ar JOIN task_annotation_assignment a ON (a.task_id, a.task_run_id, a.id) = (ar.task_id, ar.run_id, ar.assignment_id) WHERE ar.task_id = :task AND ar.run_id = :run AND ar.assignment_id = :asg AND a.assignee_membership_id = :m AND ar.author_membership_id = :m AND ar.status <> 'abandoned'`。

- 呼叫端（#777 的工作區讀取、#779 的提交）先過授權，再以呼叫者在這個任務的標記員成員資格呼叫；本函式只負責「接手的人拿不到前任的那一份」。
- 部分唯一索引 `ix_annotation_record_run_assignment_not_abandoned` 保證至多一份；所以接手的人第一次存草稿是新增一列，不可能覆寫或延續前任的紀錄。
- `AnnotationRecordRow` 不帶 `note`（本專案不渲染）；不 JOIN 任何資料集或答案表。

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

## 關鍵情境

三張圖對應 #766 移交的三條驗收標準。三條的 Given 要有「已提交」「未提交」的作業，而發布（#768）與提交（#779）都還沒有入口，所以驗收以服務層與整合測試直接寫入作業資料，再呼叫既有的成員管理端點（工作假設 A3，待 clarification 確認 system-analysis 待決 10）。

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
| §已知限制             | 修改     | 「成員停用或移除時的作業退回…」一列寫明標記員那一側由 §標記作業資料 接上                                                                                                                                                |
| §決策紀錄             | 新增一列 | 2026-12-18 規劃列                                                                                                                                                                                                       |

## 資料模型異動

- 字典：`docs/diagrams/architecture/data-table-dictionary.mdx`（front matter、ER 圖說明、§六 開頭段、§`task_run_cycle`、§`task_sample_snapshot`、§`task_run`、§`task_run_item`、§`task_annotation_assignment`、§`submission`、§`run` 組的關聯與限制、§`annotation_record`、§`annotation_history_event`、§`annotation` 與 `review` 組的關聯與限制、附錄的限制條數、§待決 第 4 列、§決策紀錄）
- ER：`docs/diagrams/architecture/database-schema.er.json`（上述欄位的說明、`task_run_cycle`、`task_run_item`、`task_annotation_assignment`、`submission` 的表說明）
- `pnpm check:er` 已通過；張數、欄數與單欄 FK 數不變（48 張、407 欄、47 個），沒有新欄位
- 「已落地」標記由 `dba` 在 migration 合併時加（已落地 21 張 → 30 張），ER 的 `meta.description` 同步

一個 Alembic revision（接在 `5fc62f3609c4` 之後），只有 `CREATE TABLE` 與 `CREATE INDEX`，不重建也不改任何既有表：

| 表                           | 異動 | 欄位／索引                                                                                                                                                                                                                                                                                                                                                      | 波及的表（依字典 FK 與被參照）                                                                                                                                                    | Alembic migration 可逆                              | SQLite 與 PostgreSQL 的差異                                                                            |
| :--------------------------- | :--- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------- | :----------------------------------------------------------------------------------------------------- |
| `task_run_cycle`             | 新表 | 11 欄照字典；唯一 `(task_id, id)`、`(task_id, cycle_no)`；**新增**部分唯一 `ix_task_run_cycle_task_id_open (task_id) WHERE closed_at IS NULL`；CHECK `cycle_no >= 1`、`closed_at` 與 `close_reason` 同時為空或同時非空、`close_reason` 限 `rejected`／`completed`；`rejection_reason` 伺服器預設 `''`；**`dataset_version_id` 不帶 FK**                         | 參照 `task`、`task_config_version`（複合）；被 `task_trial_round`、`task_sample_snapshot`、`task_run` 參照                                                                        | 可逆：downgrade 依反向順序 `DROP TABLE`；遺失全部列 | 部分索引兩邊都支援（`postgresql_where`、`sqlite_where` 同一個條件）                                    |
| `task_trial_round`           | 新表 | 13 欄照字典；唯一 `(task_id, id)`、`(task_run_cycle_id, round_no)`；CHECK `round_no >= 1`、`sampling_value >= 1`、第二回合起兩組摘要必填、`iaa_computation_status` 三值（預設 `pending`）                                                                                                                                                                       | 參照 `task_run_cycle`、`task_guideline_version`（複合）、`users`；被 `task_run` 參照                                                                                              | 同上                                                | —                                                                                                      |
| `task_sample_snapshot`       | 新表 | 11 欄照字典；`target_agreement_overrides` 預設 `{}`；CHECK `min_annotators >= 2`、`requested_sampling_value >= 1`（「試標非空、正式為空」改標應用層）                                                                                                                                                                                                           | 參照 `task_run_cycle`、`users`；被 `task_run` 參照（唯一）                                                                                                                        | 同上                                                | `json` 欄兩邊都用 `sa.JSON`（PostgreSQL 是 `json`、SQLite 是 JSON 文字），照字典不用 `jsonb`           |
| `task_run`                   | 新表 | 12 欄照字典；唯一 `(task_id, id)`、**新增**唯一 `(id, task_run_cycle_id)`、唯一 `sample_snapshot_id`、唯一 `(trial_round_id, publication_idempotency_key)`、部分唯一 `(task_id, publication_idempotency_key) WHERE run_type = 'official_run'`、部分唯一 `(task_id) WHERE run_type = 'official_run'`；CHECK `run_type` 兩值、正式標記沒有回合、`item_count >= 1` | 參照 `task_run_cycle`、`task_trial_round`、`task_guideline_version`（複合）、`task_sample_snapshot`、`users`；被 `task_run_item`、`task_annotation_assignment`、`submission` 參照 | 同上                                                | `trial_round_id` 為空時唯一 `(trial_round_id, key)` 兩邊都把 NULL 當不同值，所以正式標記另以部分唯一擋 |
| `task_run_item`              | 新表 | 4 欄照字典；PK `(task_run_id, dataset_item_id)`；唯一 `(task_run_cycle_id, dataset_item_id)`、`(task_run_id, list_position)`；**新增**複合 FK `(task_run_id, task_run_cycle_id)` → `task_run(id, task_run_cycle_id)` CASCADE；**`dataset_item_id` 不帶 FK**                                                                                                     | 參照 `task_run`；被 `task_annotation_assignment` 參照                                                                                                                             | 同上                                                | —                                                                                                      |
| `task_annotation_assignment` | 新表 | 8 欄照字典；唯一 `(task_id, task_run_id, id)`、`(task_run_id, dataset_item_id, slot_no)`；**新增**索引 `ix_task_annotation_assignment_task_id_assignee (task_id, assignee_membership_id)`；CHECK `slot_no >= 1`                                                                                                                                                 | 參照 `task_run`（複合）、`task_run_item`（複合）、`task_membership`（複合）；被 `annotation_record`、`annotation_history_event` 參照（之後還有 review 組、排除紀錄）              | 同上                                                | PostgreSQL 不會自動替 FK 欄建索引，交接與作業數的查詢靠這個索引                                        |
| `submission`                 | 新表 | 12 欄照字典；唯一 `(task_id, id)`、`(task_run_id, idempotency_key)`；CHECK `status` 四值（預設 `pending`）、`failed` 要有 `failure_code`、`done`／`failed` 要有 `finished_at`                                                                                                                                                                                   | 參照 `task_run`、`task_membership`（都複合）；目前沒有被參照                                                                                                                      | 同上                                                | —                                                                                                      |
| `annotation_record`          | 新表 | 10 個識別碼（12 欄）照字典；**新增**部分唯一 `ix_annotation_record_run_assignment_not_abandoned (run_id, assignment_id) WHERE status <> 'abandoned'`、索引 `ix_annotation_record_task_id_author_status (task_id, author_membership_id, status)`；CHECK `version >= 1`、`status` 三值、`submitted` 要有 `submitted_at`、`abandoned` 要有 `abandoned_at`          | 參照 `task_annotation_assignment`、`task_membership`（都複合）；被 `annotation_history_event.annotation_record_id` 指（字典沒有 FK，照字典不加）                                  | 同上                                                | 部分索引同上                                                                                           |
| `annotation_history_event`   | 新表 | 19 欄照字典；唯一 `(run_id, assignment_id, event_no)`；索引 `occurred_at`；CHECK `event_no >= 1`、`action` 八值、改答案的三種 action 要有 `result_snapshot`、四個來源欄至多一個非空、`started_at` 與 `lead_time_ms` 成對、`lead_time_ms >= 0`；`account_session_id` FK → `account_session.id` RESTRICT                                                          | 參照 `task_annotation_assignment`、`task_membership`（都複合）、`account_session`；三個來源欄指向還沒落地的 review 組表，照字典不設 FK                                            | 同上                                                | —                                                                                                      |

**兩欄先不帶 FK**（工作假設 A2 的設計決定）：`task_run_cycle.dataset_version_id` 與 `task_run_item.dataset_item_id` 指向 `dataset` 組，那組還沒有表。三個做法比較：

| 做法                                                                 | 問題                                                                                                                                                                                                                                                                                                                                                                             |
| :------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 先落 `dataset_version`、`dataset_item` 的最小骨架                    | 要連帶 `dataset`、`dataset_import_batch` 才接得上（`dataset_item` 的父表鏈），等於替 `dataset` 模組（#737）先定一半結構，而它的設計還沒做；也違反「每張表只屬一個模組、由該模組的 change 落地」                                                                                                                                                                                  |
| 兩欄可空                                                             | `dataset_item_id` 是 `task_run_item` 的主鍵之一、也是 `task_annotation_assignment` 複合 FK 的一部分，不能可空                                                                                                                                                                                                                                                                    |
| **`NOT NULL`、不帶 FK，FK 由 `dataset` 組的 migration 補上**（採用） | 只差「這個 ID 存在」那一道 DB 保證；在那之前由寫入者（#768 的發布）經 `dataset` 的 service 確認。PostgreSQL 補 FK 是 `ALTER TABLE … ADD CONSTRAINT`（會驗既有列，有孤兒列就失敗、不會靜默）；SQLite 要重建這兩張表，比照 `be8c6af4c475` 只在兩張表沒有列時執行、有列就停下說明。發布必須綁一個已定版的資料集版本，`dataset` 組沒有表就發布不了，所以實際上補 FK 時這兩張表是空的 |

**不隨這一批落地的**：`task.current_run_cycle_id`（字典寫「由發布的 migration 補上」；在 SQLite 加延後複合 FK 要重建 `task`，留給 #768 決定是否需要，SD-3）、`task_trial_iaa_result`（#784 寫）、`task_annotation_exclusion`（#770）、`review` 組六張（#780、#781）。

**模型與測試的連動**（給 `dba` 與 `backend-developer`）：九張表加進 `tests/support/db_comments.py` 的 `LANDED_TABLES`，每張表與每欄都要有註解；`work_states.py` 推出的 CHECK 文字要與 migration 的字面相同，`tests/unit/test_check_constraints_match_migrations.py` 加這幾組；migration 的 CHECK 條件寫成模組層常數，比照 `5fc62f3609c4`。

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

| 待決                               | 本設計的寫法                                                                                                                                                  | 狀態                                  | 定案不同時後端要改什麼                                                                                                            |
| :--------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------ | :------------------------------------ | :-------------------------------------------------------------------------------------------------------------------------------- |
| 1 submission 指哪一個（A1）        | `submission` 照字典是「一次背景評分工作」；五維定址與「已放棄」落在 `task_annotation_assignment` 加 `annotation_record`（加回合、執行、成員資格）             | 待 clarification 確認                 | 選 (b)：另建「提交紀錄」表，`annotation_record` 與交接處理器改指向它，字典 §六、§七 重寫                                          |
| 2 五維定址算不算滿足（A1）         | 角色由 `author_membership_id` 指向的成員資格帶出、標記階段由 `task_run.run_type` 帶出、審核員維在審核組的表（`reviewer_membership_id`）；標記員紀錄沒有佔位值 | 待 clarification 確認                 | 要另存角色、階段欄或佔位值：`annotation_record` 加欄，字典與 migration 跟著改                                                     |
| 3 父表鏈與資料集（A2）             | 落發布與執行組五張；`dataset` 組不落，兩個 FK 由 `dataset` 的 migration 補上（[§資料模型異動](#資料模型異動)）；#737 是否排到 #768 之前不影響本 change 的結構 | 待 clarification 確認（排序屬維護者） | 選 (a)：本 change 要先落 `dataset` 組的骨架並加 FK                                                                                |
| 4 落地哪些表（A2）                 | 九張；排除紀錄、試標 IAA 結果與 review 組六張留給 #770、#784、#780、#781                                                                                      | 待 clarification 確認                 | 多落哪張就多一個 `CREATE TABLE`；作業數加「沒有排除紀錄」的條件                                                                   |
| 5 待審單位的指派審核員             | 不在本 change（#780）；本設計不加欄位                                                                                                                         | 待 clarification 確認                 | #780 決定加欄或推導                                                                                                               |
| 6 作業數算到哪（A3）               | 只有 `open_annotations` 讀真實資料；審核負荷與三個池子維持 0（#780、#781）                                                                                    | 待 clarification 確認                 | 一次算齊：`RecordedWorkload` 要讀 review 組，表也要先落                                                                           |
| 7 已提交的名額要不要清受派者（A3） | 不清：已提交的名額保留受派者，只有還沒有已提交紀錄的名額改空值                                                                                                | 待 clarification 確認                 | 也清：`release_unsubmitted` 拿掉 `NOT EXISTS`，作業狀態的推導順序（已完成先於未指派）讓畫面不變，但 #770 的未指派清單要排除已完成 |
| 8 已放棄草稿誰能讀                 | 本 change 沒有讀它的入口；`current_record` 對任何人都不回 `abandoned` 的紀錄                                                                                  | 待 clarification 確認                 | 開放給專案負責人：#770 或 #781 另寫一個讀已放棄紀錄的函式，不經 `current_record`                                                  |
| 9 評分工作的觸發成員               | 照字典 `submitted_by_membership_id NOT NULL`；寫入者改照 ADR-003 D14（定稿時系統建立）；觸發成員記誰與人工重送列字典 §待決 第 4 列                            | 待 clarification 確認                 | 系統觸發、不記成員：欄改可空（migration 尚未部署前改本 revision）                                                                 |
| 10 S179–S181 怎麼驗（A3）          | 服務層與整合測試直接寫入作業資料，呼叫既有的成員管理端點與 `current_record` 驗完三條，ledger 結清                                                             | 待 clarification 確認                 | 只驗資料面、再移交：ledger 維持 partial，指向 #768 或 #770                                                                        |
| 11 04-01 入口不列評分工作          | 不影響後端；字典的收錄原則已寫明它沒有規格條文                                                                                                                | 待 clarification 確認                 | —                                                                                                                                 |
| 12 03-03 補業務流程                | 不影響後端                                                                                                                                                    | 待 clarification 確認                 | —                                                                                                                                 |
| M3 `abandoned_at` 的寫入時機       | 字典已照 03-03 第 13 條改成停用、移除或重新指派都寫                                                                                                           | 已改（字典）                          | —                                                                                                                                 |
| M4 字典張數不一致                  | front matter 與 ER 圖說明改為 48 張、407 欄                                                                                                                   | 已改（字典）                          | —                                                                                                                                 |
| M5 評分工作的建立者                | 字典寫入者改照 ADR-003 D14                                                                                                                                    | 已改（字典）                          | —                                                                                                                                 |

## 技術待決問題

| #    | 問題                                                                                                                                                | 建議                                                                                                                                                                                                                         | 狀態             |
| :--- | :-------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------- |
| SD-1 | 週期關閉（退回草稿、正式標記完結）時，那一輪還沒提交的名額與草稿要不要處理；本 change 的交接只動未關閉週期                                          | 由 #768 在關閉週期的交易裡決定（例如草稿一併轉 `abandoned`）；交接處理器與作業數都只看 `closed_at IS NULL` 的週期                                                                                                            | 交給 #768        |
| SD-2 | 存草稿與提交要和交接序列化                                                                                                                          | #777、#779 的寫入先 `SELECT … FROM task_annotation_assignment WHERE id AND assignee_membership_id = 呼叫者 FOR UPDATE`，鎖不到（受派者已改）就拒絕；這樣交接與提交誰先都不會讓已提交的名額被退回、也不會讓退回後還寫得進草稿 | 交給 #777、#779  |
| SD-3 | `task.current_run_cycle_id` 要不要落                                                                                                                | 「目前週期」可由 `task_run_cycle` 的部分唯一（至多一輪沒關掉）查出；#768 若仍要這一欄，SQLite 加延後複合 FK 要重建 `task`，需比照 `be8c6af4c475` 的空表檢查或另想做法                                                        | 交給 #768        |
| SD-4 | `task_sample_snapshot.target_agreement_overrides` 要快照 `task.target_agreement_overrides`，而那一欄還沒落地                                        | 發布時先寫 `{}`，指標與門檻登錄（#1115）落地後改成快照任務的值                                                                                                                                                               | 交給 #768、#1115 |
| SD-5 | `annotation_history_event` 指向 `account_session`（RESTRICT），而 `account` 的 13 個月清除用的 `SessionReferenceChecker` 還是 `NoSessionReferences` | 本 change 沒有寫歷程的路徑，表是空的，清除不會撞到；第一個寫歷程事件的 change（#777 起）實作並接上 checker（`backend-modules.mdx` §已知限制 已記）                                                                           | 交給 #777        |
| SD-6 | 作業數的查詢量                                                                                                                                      | 一個任務一次 `GROUP BY`，靠 `(task_id, assignee_membership_id)` 索引與 `annotation_record` 的 `(run_id, assignment_id)` 部分唯一索引；確認視窗一次只問一個成員                                                               | 不需處理         |
