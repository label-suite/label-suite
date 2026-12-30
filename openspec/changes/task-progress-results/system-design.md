# System Design

本文件是 change `task-progress-results`（issue #1258）的後端設計。名稱 2026-12-29 照 `main` 的 `78566a88e` 對過：#1147、#1199、#1200、#774、#773、#1279、#778、#1317、#1327、#1338、#1369、#1370、#1414、#1419、#1228、#1319、#1406、#1478 都已合併；#1229 照它已歸檔的分支 `f530f0454`（PR #1510）寫，標「#1229」；#1479 照規劃 `441b729b3`，標「#1479」。本單在 **#1229、#1479 與 #1524 合併之後**才實作。用詞沿用 `system-analysis.md`；「名額」是一份標記作業，也就是 `task_annotation_assignment` 的一列。欄位與錯誤碼的全文在 `api-contract.md`。

## 決定

| #   | 決定                                                                                                                            | 沒有選的做法與代價                                                                                                       |
| :-- | :------------------------------------------------------------------------------------------------------------------------------ | :----------------------------------------------------------------------------------------------------------------------- |
| P1  | 答案只有一個出口 `AnswerReader`。它先問 `ANSWER_POLICY` 這一頁哪幾筆樣本先不給看，才去讀 `answer_payload`；其他查詢都不選這一欄 | 每個查詢自己加條件：規則一變，要改清單、細項、統計三處，漏一處就外洩。代價是每一頁多一句 SQL                             |
| P2  | 重新指派與排除都經過 #1147 的 `ClosingActionRunner`                                                                             | 重新指派自己鎖、自己檢查：少數一次名額，但同樣的鎖與狀態檢查會有兩份。重新指派不可能讓回合完成，這次檢查是白做的         |
| P3  | 不用重送鍵。同樣的請求再送一次，靠名額現在的樣子認出來，回原結果                                                                | 加 `Idempotency-Key`：要多一張表或多一欄。代價是兩位負責人選了**同一個人**時，兩邊都會看到成功；只寫一次、只有一筆稽核   |
| P4  | 退回自誰與原因存成名額的兩欄，只留最後一次                                                                                      | 另開一張退回紀錄表：留得住每一次，但一次退回幾萬筆就要多寫幾萬列，而規格只要目前未指派的那一次。代價是更早的退回查不到   |
| P5  | 審核單位的狀態只讀 #1327 的 `unit_state`，和合計掛在同一個 `REVIEW_PROGRESS` 上                                                 | 這一頁自己推一次狀態：審核上線後，合計說有爭議、結果表仍寫「待審」                                                       |
| P6  | 每個端點的讀取都在一個 `read_snapshot` 裡；摘要與成員進度表是同一個回應                                                         | 拆成兩個端點：各自較小，但兩次讀之間有人提交，加總就對不上                                                               |
| P7  | 樣本的文字與編號沿用 `ItemTextReader`，在 Python 挑欄位                                                                         | 在 SQL 用 JSON 運算子只取要的欄位：那一筆的**任何一欄**含 `U+0000` 時 PostgreSQL 會失敗（實測）                          |
| P8  | 八種輸出類型在 `output_types.json` 各登錄一種呈現方式，共五種；程式只認呈現方式                                                 | 依輸出類型的名稱分支：新增一種就要改程式，違反 Hard Rule 5                                                               |
| P9  | 不存統計或進度的快取，每次重算                                                                                                  | 存一份累計：讀取快，但每個寫入點都要維護，漏一個就永遠不準。代價是大任務讀得慢，見 §資料量                               |
| P10 | 依樣本 ID 排序，靠存好的排序用字串，不在請求裡讀出每一筆的 `id`；見 §排序                                                       | 每次讀出 20 萬筆的 `id` 再排：#1338 量過，400 MB 的資料要 17 到 29 秒，超過上限。代價是在 #1338 的表多存兩欄             |
| P11 | 標記分布統計用 #1478 已建的純函式，讀作答用它的同一段分批程式；見 §標記分布統計、§讀作答的共用程式                              | 自己各寫一份：規格 04-01 第 71 條要兩頁的數字相同，記憶體與時間的上限也要再證明一次                                      |
| P12 | 已送出的作答被作廢時，還沒有人審過的審核單位一起刪除；見 §作廢已送出的作答                                                      | 留著單位、只拿掉審核員：待審會一直多一個，試標結束不了；接手的人第一次送出還會撞到重複的單位                             |
| P13 | 一個回應的作答內容最多 8 MiB，看的人自己的草稿也算；放不下的標出來，由第二個請求讀；見 §作答內容的上限                          | 不設上限：一份合法的作答到 5 MiB，一頁 100 筆、每筆好幾份會到幾 GB，行程先用完記憶體。縮小每頁筆數：規格定了 20、50、100 |

## 分層與類別

除了標明的，都在 `backend/app/modules/task/`。

| 層            | 檔案                                                                                                                               | 狀態                 | 做什麼                                                                                                                                                                                                 |
| :------------ | :--------------------------------------------------------------------------------------------------------------------------------- | :------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 沿用（已建）  | `output_types.json`、`answer_formats.py`、`answer_values.py`、`answer_settings.py`                                                 | 不改                 | 呈現方式、作答的形狀與檢查、凍結設定裡的標籤與維度（#774、#778）                                                                                                                                       |
| 沿用（#1478） | `answer_names.py`、`answer_statistics.py`                                                                                          | 只加一個可省略的參數 | 標籤路徑換名稱、一筆樣本的分布；`OutputTally.result` 加 `relations_after`，見 §標記分布統計                                                                                                            |
| 沿用（#1478） | `answer_excerpt.py` 的 `AnsweredForm`、`name_search.py`、`answer_tones.py`                                                         | 不改                 | 前者說一種輸出類型怎麼讀；後兩個是審核員清單自己的，本單不用                                                                                                                                           |
| 純函式        | `answer_bands.py`                                                                                                                  | 新增                 | `band_of`：一個分數在界內、高於或低於；只給標記結果                                                                                                                                                    |
| 純函式        | `item_summary.py`（#773、#1279、#1338）                                                                                            | 修改                 | `SearchEntry` 多兩個排序值，由 `search_entry` 算，截法和 `sample_label` 相同；`RunItem`、`summarise`、`SUMMARY_MAX_LENGTH` 不變                                                                        |
| 純函式        | `result_order.py`                                                                                                                  | 新增                 | 成員進度表與標記結果可以排序的欄位、預設與同分的順序，見 §排序                                                                                                                                         |
| 純函式        | `run_progress.py`（#1147）                                                                                                         | 修改                 | `RunProgress`、`ReviewCounts` 加 `arbitration_items`；`RunProgress` 另加 `excluded`                                                                                                                    |
| Service       | `service/answer_access.py`                                                                                                         | 新增                 | `AnswerViewer`、`AnswerPolicy`、`AnswerReader`、接點 `ANSWER_POLICY`                                                                                                                                   |
| Service       | `service/own_submission_first.py`                                                                                                  | 新增                 | `OwnSubmissionFirst`；條件沿用 #1228 的 `own_open_slots`，不另寫一句，見 §自己還沒提交的那一筆                                                                                                         |
| Service       | `service/stage_runs.py`                                                                                                            | 新增                 | 目前這一輪有哪些階段、選的是哪一個、各自的結果，與這一輪凍結的設定（`config`）                                                                                                                         |
| Service       | `service/annotation_progress.py`                                                                                                   | 新增                 | 摘要與成員進度表                                                                                                                                                                                       |
| Service       | `service/annotation_slots.py`                                                                                                      | 新增                 | 未指派清單、成員標記細項                                                                                                                                                                               |
| Service       | `service/annotation_results.py`                                                                                                    | 新增                 | 標記結果表與篩選的選項                                                                                                                                                                                 |
| Service       | `service/slot_actions.py`                                                                                                          | 新增                 | 重新指派、排除；**已審過的作答能不能作廢由它決定**                                                                                                                                                     |
| Service       | `service/item_texts.py`、`service/search_texts.py`、`repository/search_texts.py`（#773、#1279、#1338）                             | 修改                 | `ListText.summary` 改成可以是 `None`，見 §樣本編號與摘要；`service/annotation_items.py` 跟著改一處，標記清單的回應不變。後兩個檔案寫入樣本編號的排序值，見 §排序                                       |
| Service       | `service/run_progress_reader.py`、`service/review_progress.py`                                                                     | 修改                 | `RunProgressReader.read` 帶出 `excluded` 與 `arbitration_items`；`RecordedReviews.counts` 的 `arbitration_items` 用 #1350 的件數；#1479 改寫的 `require_every_unit` 照用                               |
| Service       | `service/annotation_work.py`                                                                                                       | 修改                 | 退回時把 `lapse.kind` 一起交給 repository                                                                                                                                                              |
| Repository    | `repository/slot_states.py`（#773）                                                                                                | 不改                 | `slot_state()` 與 `join_slot_state()`，五個值照規格的順序                                                                                                                                              |
| Repository    | `repository/run_progress.py`（#1147、#1229）                                                                                       | 修改                 | `SlotCounts` 加 `excluded`；以 #1229 改過的那一句為底，它的合併條件與 `CASE` 不換                                                                                                                      |
| Repository    | `repository/annotation_progress.py`、`repository/annotation_results.py`                                                            | 新增                 | 每位成員的合計、未指派清單、一位成員的提交；結果表的樣本與子列。都不選 `answer_payload`                                                                                                                |
| Repository    | `repository/stored_answers.py`                                                                                                     | 由 #1478 搬出        | `StoredAnswer`、`SubmittedAnswerRepository.submitted_answers`、`in_given_order`；審核員清單與本單共用，見 §讀作答的共用程式                                                                            |
| Service       | `service/stored_answers.py`                                                                                                        | 由 #1478 搬出        | `StoredAnswerError`、`PAGE_BYTES`、`answered_forms`、`in_batches`、`outputs_in`                                                                                                                        |
| Repository    | `repository/annotation_answers.py`                                                                                                 | 新增                 | `OwnAnswerRepository.own_answers`：看的人自己還有效的那幾份，草稿也算；用同一段分批的程式                                                                                                              |
| Repository    | `repository/review_viewers.py`（#1228）                                                                                            | 修改                 | `own_open_slots` 與 `own_open_items` 改收好幾次執行；#1228 的呼叫端跟著改，行為不變                                                                                                                    |
| Repository    | `repository/slot_writes.py`                                                                                                        | 新增                 | 讀一個已經鎖住的名額、改受派者、讀與作廢有效的紀錄（`live_record`、`abandon`）、寫排除紀錄；不判斷能不能做；寫入的方法第一個參數都是 `LockedRun`。鎖名額用 `ReviewUnitRepository.lock_slot`，不另寫    |
| Repository    | `repository/review_units.py`、`repository/review_drafts.py`                                                                        | 修改                 | 各加一個刪除：`ReviewUnitRepository.discard` 刪一個單位，`ReviewDraftRepository.delete_of` 刪它的決策草稿；都不判斷能不能刪。鎖單位與看有沒有人審過用既有的 `lock` 與 `progress`，見 §作廢已送出的作答 |
| Repository    | `repository/annotation_work.py`                                                                                                    | 修改                 | `release_unsubmitted` 多寫兩欄                                                                                                                                                                         |
| Model         | `models/assignments.py`                                                                                                            | 修改                 | 兩欄                                                                                                                                                                                                   |
| Router        | `router/annotation_progress.py`、`router/annotation_results.py`、`router/slot_actions.py`                                          | 新增                 | 八個端點                                                                                                                                                                                               |
| Schemas       | `schemas/annotation_progress.py`、`schemas/annotation_results.py`、`schemas/slot_actions.py`                                       | 新增                 | 明列欄位，見 `api-contract.md`                                                                                                                                                                         |
| 沿用（已建）  | `dataset` 的 `public_values`、`iter_public_values`、`is_public_in_every_record`；`repository/public_items.py`、`public_columns.py` | 不改                 | 只回點名的公開欄位；整份資料集的 `id` 能不能當編號（#773、#1279）                                                                                                                                      |
| core          | `core/audit_registry.py`                                                                                                           | 修改                 | 兩個稽核動作                                                                                                                                                                                           |
| 入口          | `frontend/nginx.conf`                                                                                                              | 修改                 | 兩個 `POST` 路徑放寬到 3 MiB，見 §重新指派與排除                                                                                                                                                       |
| 沿用          | `ClosingActionRunner`、`RunProgressReader`、`round_agreement`、`REVIEW_PROGRESS`（#1147）                                          | —                    | 鎖與完成檢查、五種數字、回合結果、審核的接點                                                                                                                                                           |
| 沿用          | `TrialRoundRepository`、`member_directory`、`TaskRoleReader`、`TASK_LEADER_ONLY`                                                   | 不改                 | 目前這一輪、姓名、角色、第 4 步條件                                                                                                                                                                    |
| 沿用 core     | `require_permission`、`read_snapshot`、`AuditRecorder`、`Clock`                                                                    | 不改                 | 搜過 `app/core/` 與 `app/modules/task/`：沒有「誰看得到答案」的判定，也沒有輸出類型的呈現方式可以沿用                                                                                                  |

`ignore_imports` 不必加：`item_texts` 那一條已經在。姓名走既有的 `member_directory`。

```mermaid
classDiagram
  direction LR
  class get_task_annotation_progress {
    <<router>>
  }
  class list_task_unassigned_annotations {
    <<router>>
  }
  class list_task_member_annotations {
    <<router>>
  }
  class list_task_annotation_results {
    <<router>>
  }
  class create_task_annotation_reassignment {
    <<router>>
  }
  class create_task_annotation_exclusion {
    <<router>>
  }
  class TaskAnnotationProgressService {
    <<service>>
    +get(grant AccessGrant, stage str | None, sort MemberSort) TaskAnnotationProgressData
  }
  class TaskAnnotationSlotService {
    <<service>>
    +unassigned(grant AccessGrant, stage str | None, limit int, offset int) UnassignedPageData
    +member(grant AccessGrant, membership_id UUID, stage str | None, limit int, offset int) MemberAnnotationPageData
  }
  class TaskAnnotationResultsService {
    <<service>>
    +list(grant AccessGrant, filters ResultFilters, sort ResultSort, limit int, offset int) TaskAnnotationResultsData
  }
  class TaskSlotActionService {
    <<service>>
    +reassign(grant AccessGrant, request ReassignmentCreate) SlotActionOutcome
    +exclude(grant AccessGrant, request ExclusionCreate) SlotActionOutcome
  }
  class StageRunReader {
    <<service>>
    +read(task_id UUID, wanted str | None) StageRuns
  }
  class ItemTextReader {
    <<service，已建>>
    +list_summaries(config StoredSettings, items Sequence~RunItem~, locale str, named bool) Mapping~UUID, ListText~
  }
  class RunItem {
    <<frozen dataclass>>
    +item_id UUID
    +position int
  }
  class AnswerReader {
    <<service>>
    +open(grant AccessGrant) AnswerViewer
    +read(viewer AnswerViewer, config StoredSettings, samples Collection~SampleKey~, units Sequence~AnswerUnit~) AnswerBatch
  }
  class AnswerPolicy {
    <<Protocol>>
    +withheld(db AsyncSession, viewer AnswerViewer, samples Collection~SampleKey~) frozenset~SampleKey~
  }
  class OwnSubmissionFirst
  class ClosingActionRunner {
    <<service #1147>>
    +run(action ClosingAction, write Callable, replay Callable | None) T
  }
  class RunProgressReader {
    <<service #1147>>
    +read(task_id UUID, run_id UUID | None) RunProgress | None
  }
  class ReviewProgressReader {
    <<Protocol #1147>>
    +counts(db AsyncSession, task_id UUID, run_id UUID, submitted int) ReviewCounts
    +unit_state(slot SlotColumns) ColumnElement~str~
  }
  class AnnotationProgressRepository {
    <<repository>>
    +member_counts(task_id UUID, run_id UUID) list~MemberCountRow~
    +reviewer_counts(task_id UUID, run_id UUID) list~ReviewerCountRow~
    +unassigned(task_id UUID, run_id UUID, limit int, offset int) SlotPage
    +holders(run_id UUID, item_ids Collection~UUID~) Mapping~UUID, frozenset~UUID~~
    +submitted_by(task_id UUID, run_id UUID, membership_id UUID, unit_state ColumnElement, limit int, offset int) SlotPage
  }
  class AnnotationResultsRepository {
    <<repository>>
    +any_submitted(run_ids Sequence~UUID~) bool
    +items(run_ids Sequence~UUID~, filters ResultFilters, sort ResultSort, unit_state ColumnElement, limit int, offset int) ItemPage
    +slots(run_ids Sequence~UUID~, item_ids Collection~UUID~, unit_state ColumnElement) list~ResultSlotRow~
  }
  class SubmittedAnswerRepository {
    <<repository>>
    +submitted_answers(run_ids Collection~UUID~, slot_ids Collection~UUID~, most_bytes int | None) AsyncGenerator~StoredAnswer~
  }
  class SlotWriteRepository {
    <<repository>>
    +run_of(task_id UUID, assignment_id UUID) UUID | None
    +slot(locked LockedRun, assignment_id UUID) SlotRow | None
    +assign(locked LockedRun, assignment_id UUID, membership_id UUID) None
    +exclude(locked LockedRun, assignment_id UUID, user_id UUID, reason str) None
  }
  class TaskAnnotationAssignment {
    <<model 修改>>
    +id UUID
    +assignee_membership_id UUID | None
    +released_from_membership_id UUID | None
    +release_reason str | None
    +updated_at datetime
  }
  class TaskAnnotationExclusion {
    <<model #1147>>
    +assignment_id UUID
    +excluded_by_user_id UUID
    +excluded_at datetime
    +reason str
  }
  class AnnotationRecord {
    <<model>>
    +assignment_id UUID
    +author_membership_id UUID
    +answer_payload dict
    +status str
    +submitted_at datetime | None
  }
  get_task_annotation_progress --> TaskAnnotationProgressService
  list_task_unassigned_annotations --> TaskAnnotationSlotService
  list_task_member_annotations --> TaskAnnotationSlotService
  list_task_annotation_results --> TaskAnnotationResultsService
  create_task_annotation_reassignment --> TaskSlotActionService
  create_task_annotation_exclusion --> TaskSlotActionService
  TaskAnnotationProgressService --> StageRunReader
  TaskAnnotationProgressService --> RunProgressReader
  TaskAnnotationProgressService --> AnnotationProgressRepository
  TaskAnnotationSlotService --> StageRunReader
  TaskAnnotationSlotService --> AnnotationProgressRepository
  TaskAnnotationSlotService --> AnswerReader
  TaskAnnotationSlotService --> ItemTextReader
  TaskAnnotationResultsService --> StageRunReader
  TaskAnnotationResultsService --> AnnotationResultsRepository
  TaskAnnotationResultsService --> AnswerReader
  TaskAnnotationResultsService --> ItemTextReader
  TaskSlotActionService --> ClosingActionRunner
  TaskSlotActionService --> SlotWriteRepository
  ItemTextReader ..> RunItem
  AnswerReader --> AnswerPolicy
  AnswerPolicy <|.. OwnSubmissionFirst
  AnswerReader --> SubmittedAnswerRepository
  RunProgressReader --> ReviewProgressReader
  SubmittedAnswerRepository --> AnnotationRecord
  AnnotationProgressRepository --> TaskAnnotationAssignment
  AnnotationResultsRepository --> TaskAnnotationAssignment
  SlotWriteRepository --> TaskAnnotationAssignment
  SlotWriteRepository --> TaskAnnotationExclusion
```

## 端點

八個端點都掛 `task.detail.view`，tag 是 `task`，路徑前綴 `/api/v1/tasks/{taskId}`。

| operationId                        | 路徑                                           | 給誰                                          |
| :--------------------------------- | :--------------------------------------------- | :-------------------------------------------- |
| `getTaskAnnotationProgress`        | `GET /task-annotation-progress`                | 專案負責人、審核員                            |
| `listTaskUnassignedAnnotations`    | `GET /task-unassigned-annotations`             | 同上；可以派給誰只給專案負責人                |
| `listTaskMemberAnnotations`        | `GET /task-member-annotations/{membershipId}`  | 同上                                          |
| `listTaskAnnotationResults`        | `GET /task-annotation-results`                 | 同上                                          |
| `getTaskAnnotationResult`          | `GET /task-annotation-results/{datasetItemId}` | 同上；一筆樣本，一頁放不下時才用              |
| `getTaskAnnotationAnswer`          | `GET /task-annotation-answers/{assignmentId}`  | 同上；一份作答，放不下時才用                  |
| `createTaskAnnotationReassignment` | `POST /task-annotation-reassignments`          | 專案負責人（`TASK_LEADER_ONLY`，先於讀 body） |
| `createTaskAnnotationExclusion`    | `POST /task-annotation-exclusions`             | 同上                                          |

operationId 由路徑最後一段與回應的型別算出。三個清單的回應是 `PaginatedResponse[X]` 的子類別，多帶階段與選項，仍然會算成 `list…`（已用現在的產生函式試過）。

**選的是哪個階段**：`stage` 是 `official` 或 `r{n}`。沒給，或這一輪沒有那個回合時，照預設（正式標記中與已完成是 `official`，其他是最新的試標回合），回應寫出**實際用的**階段與第幾輪。前端發現和網址不同就拿掉參數。不回 `404`，因為 `404` 在這一頁的意思是找不到任務。沒有目前這一輪時階段是 `null`、清單是空的；正式標記一直可以選，還沒開始時沒有數字。

## 誰看得到答案

### 一個地方決定

```python
@dataclass(frozen=True, slots=True)
class AnswerViewer:            # 只有 AnswerReader.open 會建立
    task_id: uuid.UUID
    user_id: uuid.UUID
    roles: frozenset[TaskRole]

@dataclass(frozen=True, slots=True)
class AnswerUnit:              # 一份已提交的作業，沒有任何內容
    assignment_id: uuid.UUID
    run_id: uuid.UUID
    dataset_item_id: uuid.UUID
    author_membership_id: uuid.UUID

@dataclass(frozen=True, slots=True)
class SampleKey:
    run_id: uuid.UUID
    dataset_item_id: uuid.UUID

@dataclass(frozen=True, slots=True)
class AnswerBatch:
    answers: Mapping[uuid.UUID, StoredAnswer]   # 以名額識別碼為鍵；repr 不含內容
    deferred: frozenset[SampleKey]   # 沒讀完的樣本；見 §作答內容的上限
    withheld: frozenset[SampleKey]
```

1. `open(grant)` 在 `read_snapshot` 裡再讀一次這個人生效的角色，和授權時檢查過的角色取交集。授權之後、讀取之前被停用的人在這裡得到 `404`；只剩標記員的人得到 `403`。沒有專案負責人或審核員身分就拿不到 `AnswerViewer`，沒有它就讀不了答案。`open` 也排在讀階段與名單之前，所以被拒絕的人什麼都拿不到
2. 清單的查詢只給狀態與識別碼。`read` 收這一頁的**全部**樣本與其中已提交的作業；一份都沒有人提交的樣本也要判斷，不然看不出他自己還沒送出。它把樣本交給 `ANSWER_POLICY.withheld`，扣掉回來的那幾筆，才去讀其餘的內容。先不給看的內容不會離開資料庫
3. `read` 收這一輪凍結的設定 `config`，由它取出輸出類型的呈現方式，並以 `answer_values.py` 的 `dimension_names(config)` 取出 `expected_dimensions`，交給檢查函式；`AnswerReader` 自己不查設定。設定由 `StageRunReader` 在同一個快照裡讀出來，放在 `StageRuns.config`；`TaskAnnotationResultsService.list` 與 `TaskAnnotationSlotService.member` 都把它交給 `AnswerReader.read` 與 `ItemTextReader`。設定凍結在一輪，所以標記結果一頁裡有好幾次執行時也只有一份
4. 統計與上下界只從 `read` 的結果算。先不給看的樣本，統計也是 `null`，因為平均值說得出別人的答案
5. 回應每筆樣本有 `answersWithheld`，所以「先不顯示」和「還沒有人提交」分得開

### 自己還沒提交的那一筆

規格 03-03 §標記結果 第 35 到 39 條、§標記進度 第 28 條、Q102；03-03-S394 到 S399。

**規則**：同一次執行裡，看的人自己還有這一筆樣本的名額沒送出（還沒開始或只有草稿），這一筆**別人的**答案與統計就不在回應裡；標記結果與成員標記細項都照這一條。**他自己的那一份照樣給，草稿也給**（第 37 條、S398），但不帶 `band`，因為上下界是拿全體算的。他送出之後，下一次讀取就看得到別人的。其他樣本、狀態、送出時間、審核狀態、摘要、篩選、排序與標記進度的數字都照常。

`OwnSubmissionFirst` 用一句 SQL 回答整頁：這一頁的樣本裡，有名額的受派者是這個帳號（比 `user_id`，不比成員資格）、沒有排除、也沒有已送出紀錄的，是哪幾筆。這個條件就是 `repository/review_viewers.py` 的 `own_open_slots`（規格 04-01 第 89 條），本單沿用，不另寫：把它的 `run_id` 改成收好幾次執行，因為標記結果的一頁可以同時有好幾個回合，分開問會讓句數隨回合數變多。`own_open_items` 與 #1478、#1229 的呼叫端跟著改，行為不變。走名額的唯一鍵 `(task_run_id, dataset_item_id, slot_no)`，一頁最多 100 筆樣本。

**自己的那一份只有一條路**：先不顯示的樣本，`AnswerReader` 一次交給 `OwnAnswerRepository.own_answers(run_ids, slot_ids, user_id, most_bytes)`，不逐份呼叫 `current_record`。條件和 `current_record` 相同：受派者就是作者、不是作廢的；差別是以 `task_membership.user_id` 認這個帳號，所以同一個人的兩列標記員資格都讀得到。一份草稿也可以有 5 MiB，所以它和別人的作答用同一段分批程式、算進同一個 8 MiB；放不下的標出來。只有 `service/answer_access.py` 可以用它，別人的草稿仍然沒有任何查詢讀得到。

**讀答案用幾句**：

| 步驟                       | 一句最多                                            | 句數                                                      |
| :------------------------- | :-------------------------------------------------- | :-------------------------------------------------------- |
| `ANSWER_POLICY.withheld`   | 100 筆樣本（一頁的上限）                            | 1                                                         |
| 已提交的答案               | 16 份短的（一份不超過 65,536 個字元），長的一份一句 | 份數除以 16 無條件進位，加上長的份數；讀到 8 MiB 就不再問 |
| 自己的那幾份 `own_answers` | 同上                                                | 同上；沒有先不顯示的樣本就 0                              |

句數只看這一頁有幾份，不看任務多大、有幾個回合。測試在兩種資料庫數句數，全部是短的作答：（1）100 筆各 3 份已提交，是 1 加 19 句；（2）100 筆都有他自己的草稿、每筆另有 2 份別人的，是 1 加 7 句，別人的內容不在回應裡；（3）兩種各半是 1 加 10 加 4 句；（4）把同樣的 100 筆分在三個回合，句數不變。

| 情況                                     | 看不看得到                             |
| :--------------------------------------- | :------------------------------------- |
| 自己的名額還沒開始，或只有草稿           | 先不顯示                               |
| 自己已提交                               | 看得到                                 |
| 自己的名額被退回（停用或移除標記員身分） | 看得到：已經不是他的了                 |
| 那個名額已被排除                         | 看得到                                 |
| 自己的名額在別次執行（含舊的一輪）       | 看得到；一筆樣本在同一輪只屬於一次執行 |
| 這一筆樣本沒有他的名額                   | 看得到                                 |
| 自己有兩列標記員資格，一列提交、一列沒有 | 別人的先不顯示；他自己的兩份都給       |

每一列在標記結果與成員標記細項各一個整合測試，以帶記號的答案搜整個回應：先不顯示時，記號與統計的數字都找不到，`answersWithheld` 是 `true`。

**擋不住的**：專案負責人可以停用自己的標記員身分，名額退回之後就看得到。每一次異動都有紀錄，不另外擋。

審核員的篩選（Q110、S421）由 #1531 做：對他隱藏歷程的那幾筆，選項與結果都不能帶出來。

### 作答內容的上限

一份作答的請求最多 5 MiB，每筆樣本要幾位標記員沒有上限，所以一頁的作答沒有天然的大小。規格沒有寫這種情況；畫面多出來的字與按鈕見 `ui-design.md` §放不下的作答，要給維護者看過。

**一般的任務只有一個請求**：整頁的作答合計在 8 MiB 以內。每頁 20 筆、每筆 3 份時，每份平均到 136 KiB 都放得下；每頁 100 筆、每筆 3 份時是 27 KiB。

| 請求                               | 給什麼                                                                                                                            | 放不下時                                                                                                                                                                                   |
| :--------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 一頁結果、一頁細項                 | 照這一頁的順序分批讀，讀到 8 MiB 就不再問，最多再多一份長的或一句短的；放進回應的也最多 8 MiB。先算完一筆樣本的全部作答才放進回應 | 沒讀完的**樣本**（細項是那一份）標 `answersDeferred`，`answers` 與 `statistics` 是 `null`                                                                                                  |
| 一筆樣本 `getTaskAnnotationResult` | **平台讀完那一筆的全部作答**，算出統計與每個人的 `band`；作答內容照放到 8 MiB                                                     | 放不下的那一份，`scores` 仍然給（數值與 `band`，很小），其他輸出類型標 `deferred`。統計的關係一段最多 200 種、20,000 個字元（至少一種），還有就給 `statisticsCursor`；排不到時 `503`，見下 |
| 一份作答 `getTaskAnnotationAnswer` | 一整份，最多就是一份的大小                                                                                                        | —                                                                                                                                                                                          |

- **統計永遠由平台從全部的作答算**，不由前端拼。一筆樣本沒讀完就沒有統計，不給半份的數字
- **誰看得到什麼完全相同**：兩個新端點都經 `AnswerReader.open` 與 `ANSWER_POLICY`，在自己的快照裡重新判斷。被藏起來的樣本不讀、不計入 8 MiB，`answersDeferred` 只看自己的那一份，所以從標記看不出別人的作答有多大。別人的草稿、未指派、已排除、別的任務、舊一輪或不存在的，回 `200` 與 `null`，不分是哪一種
- **記憶體有上限**：任何時候只有一批原文（最多一份 5 MiB，或 16 份短的）、已經要送出的內容（8 MiB）與計數在記憶體裡。統計用 `OutputTally` 一份一份累加：標籤與類型的種類由設定限制，評分只留數值，關係每一筆只留 10 位元組的摘要（#1478 量過：20 份各 5 MiB 的 140 萬筆是 14 MB），種類多時分份數。要顯示的那一段關係再回去讀原文
- **一段關係一段關係給**：`OutputTally.result` 現在只能給前 N 種或全部，全部時每一種都是一個物件。本單加可省略的 `relations_after`（上一段最後一種的次數與位置），給它後面的 N 種；不帶時結果逐字相同，審核員清單不受影響
- **一個行程一次只算一筆樣本**：`getTaskAnnotationResult` 用 #1524 的 `app.state.item_places`，**和審核員清單的 `getReviewItem` 是同一個名額**，兩頁合起來也只有一筆在算。等的人先放掉連線、還沒開快照。解析放在執行緒，不佔住事件迴圈
- **授權通過之後，在「從收到請求起 25 秒」剩下的時間內一定回答，排隊算在內**；登入與授權花的時間算在內，但不會被打斷（#1524 A9）。瀏覽器等 30 秒：
  - 排隊最多 5 秒。排不到就離開隊伍，回 `503 TASK_ANNOTATION_ANSWERS_BUSY`，什麼都還沒讀
  - 計算是另一個工作，用自己的連線。滿 25 秒或請求的人走了（換頁、逾時、關掉分頁），請求馬上結束（`503`，或沒有內容的 `499`），計算的那一個不再要下一份作答，做完手上那一步才停、才還名額，所以不會有兩筆同時在算
  - 這些 **#1524** 先做成 `service/item_places.py`：`ItemPlaces.run(work, started, still_wanted)` 與 `ItemPlace.check()`。審核員清單同時改用；本單把讀一筆樣本寫成 `work`、在要下一份作答之前叫 `check()`，不改也不另寫
- **關係的同次數依第一次出現的位置**（名額序號、在那一份裡的順序）：只留摘要時沒有文字可以比，而且一頁與一筆樣本兩條路的順序要相同
- `statisticsCursor` 不透明，帶著 `answersVersion` 與上一段最後一種的位置；中間有人改過再送，版本不同，就從頭給第一段。它不含內容，也不是別的樣本用得到的
- **版本**：`answersVersion` 是這一筆樣本每一份已送出作答的識別碼與 `annotation_record.version` 的摘要，和統計出自同一個快照；改過再送、作廢或新送出一份都會變。清單、一筆樣本、一份作答三個回應都帶。前端補一份作答時版本和那一列不同，就整列重讀，不把新的作答放在舊的統計旁邊。先不顯示的樣本只由看的人自己的那一份算，所以看不出別人改過
- 紀錄檔只有哪一個端點被標了幾筆，不寫大小、樣本與人
- **放棄**：在名額或紀錄上存大小。要多一欄與補值，只為了少讀最多 8 MiB
- **順序是固定的**：照這一頁由上而下讀，所以放不下的一定是後面的樣本，同樣的資料每次標的都一樣
- **代價**：一頁裡有很大的作答時，後面的樣本一起被標，前端逐筆補

### 讀作答的共用程式

#1478 已經做好分批讀作答，也量過 20 份各 5 MiB。它現在在審核員清單自己的檔案裡，並由 `tests/lint/test_review_list_readers.py` 限定只有那個 service 能用；本單把兩頁都要的搬出來，**行為一個字都不改**：

| 搬到                           | 從哪裡                              | 內容                                                                                                                                                                                                                                                             |
| :----------------------------- | :---------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `repository/stored_answers.py` | `repository/review_list_answers.py` | `StoredAnswer`；`submitted_answers`，參數由 `run_id` 改成 `run_ids`（標記結果的一頁有好幾次執行，條件是執行與名額都要相符，走 `(run_id, assignment_id)`）；「16 份短的一句、長的一份一句、照給的順序、夠了就停」這一段抽成 `in_given_order`，給 `own_answers` 用 |
| `service/stored_answers.py`    | `service/review_list_answers.py`    | `StoredAnswerError`、`PAGE_BYTES`、每一種輸出類型怎麼讀（`answered_forms`）、一次解析 1 MiB（`in_batches`）、`outputs_in`                                                                                                                                        |

- 留在原檔的：`ReviewListAnswerRepository.slots`、`_ItemTally`、40 個字的節錄與著色。那些是審核員清單的寫法；標記結果要整份、依上下界著色，另在 `AnswerReader` 組
- `test_review_list_readers.py` 的名單改成新的檔案路徑，另把 `OwnAnswerRepository` 列為誰都不能用；它的反例全部留著。#1478 的測試與計畫測試除了 import 路徑，斷言一條都不改
- `ReviewAnswerReader` 不能直接用：它給的是節錄，沒有「自己還沒送出的先不給別人的、自己的草稿照給」，也不收好幾次執行

### 什麼一定不會出現

| 內容                                         | 怎麼成立                                                                                                                                          | 怎麼測                                                                                                   |
| :------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------- |
| 只有標記員、非成員、已停用的人的任何資料     | 第 3 步 `403`、`404`，先於任何查詢；`open` 再確認一次                                                                                             | S10 的八種身分打八個端點，另加「授權之後才被停用」；`403` 的內容在有沒有提交時完全相同                   |
| 別人的草稿                                   | 別人的內容固定查 `status = 'submitted'`，草稿不會離開資料庫；統計、摘要、細項的筆數都不含它。看的人自己的草稿只經 `own_answers`，只在標記結果出現 | 草稿放記號字串，掃八個端點的回應與 log；自己的草稿以另一個帳號打同一頁，找不到                           |
| 已作廢的草稿                                 | 每個查詢都是 `status <> 'abandoned'`；未指派清單只給來源成員與原因                                                                                | 停用有草稿的人，掃全部回應                                                                               |
| 標準答案、切分、測試集標記、受保護的值與欄名 | 樣本的文字與編號只經 `ItemTextReader`；它只向 `dataset` 點名用途是輸入或背景的欄位與 `id`。審查結果、審查依據與證明文件沒有任何一句讀到           | 沿用 `tests/support/leak_scan.py` 與 `leak_scene.py`，加上這八個端點；含規格 03-02-S254 的標記結果那一半 |
| 缺答案的筆數與行序                           | 樣本編號不得用來源檔的行序，見下方                                                                                                                | 回應裡沒有 `source_row_no`                                                                               |
| 「無法判定」的理由、備註、作答時間、Email    | 回應明列欄位，沒有這幾個                                                                                                                          | 單元測試鎖住 schema 的欄位名稱                                                                           |
| 誰開始審了                                   | `unit_state` 只看已送出的審核                                                                                                                     | 存決策草稿前後各讀一次，回應完全相同                                                                     |

**靜態檢查沿用已建的，不另寫一份**：

- `tests/lint/test_answer_isolation_paths.py` 會找出每一個讀到 `answer_payload`、公開欄位或整列作答的檔案，沒有列進 `critical-coverage.json` 的「答案隔離」就失敗。本單要加 `service/answer_access.py`、`service/own_submission_first.py`、`service/stored_answers.py`、`repository/stored_answers.py`、`repository/annotation_answers.py`、`service/annotation_results.py`、`service/annotation_slots.py`、`answer_bands.py`，以及它指出的其他檔案（含 `service/annotation_writes.py`，#1317 移交）。涵蓋率門檻 90%
- 本單只加它沒有的兩條，放 `tests/lint/test_answer_reader_only.py`，各附一個會失敗的反例。審核員清單、審核的 `reviewed_answer` 與 IAA 是另外三條路，各有自己的檢查，不經這個出口：`SubmittedAnswerRepository` 只能由 `service/answer_access.py` 與 `service/review_list_answers.py` import，`OwnAnswerRepository` 只能由前者；`AnswerViewer(` 只能出現在 `service/answer_access.py`。那個檔案的 `COUNTS` 加上 `answer_bands.py`（#1478 已經留了說明）

標記員用的清單與工作區**不得**呼叫這八個端點或 `AnswerReader`：它們有自己的回應，`tests/lint/test_annotation_list_readers.py` 會擋。

## 讀取

### 數字

- **名額的狀態**只有一份運算式：已排除 → 已提交 → 未指派 → 草稿中 → 已指派待處理。#1147 的合計、成員進度表、清單與結果表都用它
- **五種數字**由 #1147 的 `RunProgressReader` 讀。總樣本數是 `task_run.item_count`（題目 2）；分母是全部減已排除
- **已排除的個數**出自同一句 `GROUP BY`：它本來就把已排除分成一組，只是沒有帶出來。`SlotCounts` 與 `RunProgress` 各加必填的 `excluded`，不另外查。`assignmentCount` 是未指派、未提交、已提交三個相加；整合測試在每一種準備資料上斷言 `assignmentCount + excludedCount` 等於那個階段的名額總數。完成檢查與 `review_data_exists` 不看 `excluded`
- **成員進度表**是一句 `GROUP BY` 受派者，和合計同一個快照。啟用中的標記員都列，沒有名額的是 0；已停用或已移除的，已提交大於 0 才列；「最後送出時間」是各筆**第一次送出**時間裡最晚的（`submitted_at` 改過再送不變，S419）。標記員各列已完成數的和一定等於合計的已提交，整合測試在每一種準備資料上核對
- **審核員那幾列**另一句（`reviewer_counts`）：從 `annotation_review_unit` 依 `reviewer_membership_id` 分組，數 `review_version > 0`（已完成）與等於 0 的（待完成），總數相加。條件用 `repository/review_units.py` 的：執行相同、沒有被排除（#1479 的 `state_counts` 用的那一段），不另寫。不用 `review_units()`，因為它替每個單位查位置、名額與作者，這裡都不需要。沒有人接手的單位不屬於任何一列
  - 啟用中的審核員都列，沒有單位是 0；已停用或已移除的，這個階段送出過審核才列，和標記員同一條規則。待審的離開時已交給別人，算在現在歸屬的那個人，送出過的留在他名下（#1327）。沒有送出過的作業沒有單位，所以草稿、還沒開始與已排除的未指派作業都不在裡面
  - 百分比用同一個 `completion_rate`，總數是 0 時 `null`。平均速度 `null`、寫「未知」。**最後送出時間 `null`、寫 `—`**：審核單位只存最近一次送出審核的時間，不是第一次，而規格沒有寫審核員看哪一個。品質旗標是標記員的，審核員 `null`
  - 核對：審核員各列的總數相加，加上沒有人接手的單位，等於合計的已提交；同一位審核員各階段相加，等於成員管理的 `loads`（規格 §標記進度 第 22 條）。單位和標記作業不相加
  - 決策草稿不影響這三個數字，所以仍看不出誰開始審了
- 一列是一列成員資格。移除後又加回來的人會有兩列，各算各的
- **百分比**由平台算，沿用 `annotator_work_rules.completion_rate`：到小數一位，還有沒送出的最多 `99.9`（S233）；分母是 0 時是 `null`
- **品質旗標**：已送出不到 10 筆是資料不足，其餘 `null`（決定 7）
- **尚無審核資料**：`review_data_exists(progress)` 是 `submitted > 0 or unassigned + unsubmitted == 0`，由 #1147 放在 `run_progress.py`，概覽與這裡都呼叫它。是否時，審核四項都是 `null`
- **回合的結果**沿用 #1147 概覽的 `iaaStatus` 與 `round_agreement`，回應用同一個 schema

### 清單

| 清單         | 內容與排序                                                                                           | 分頁                      |
| :----------- | :--------------------------------------------------------------------------------------------------- | :------------------------ |
| 未指派       | 選中階段裡狀態是未指派的名額；依 `list_position`、`slot_no`                                          | `limit` 預設 20、上限 100 |
| 成員標記細項 | 那一列成員資格在選中階段**已送出**的名額；依第一次送出的時間由新到舊，再依 `list_position`。草稿不列 | 同上                      |
| 標記結果     | 這一輪全部執行的樣本；預設完成時間新到舊，見 §排序                                                   | 同上                      |

- 一筆樣本的名額**全部被排除**時，結果表不列它（見 O4）
- 完成狀態：沒有排除的名額全部已提交是 `submitted`；有草稿，或交了一部分，是 `draft`；其他是 `pending`
- **篩選的對象是樣本**：五個條件都在 SQL，條件之間是「而且」。標記員與審核狀態是「任一份符合」；留下的樣本展開後仍列出全部子列
- **句數只隨這一頁的大小分批，不隨總筆數、頁次與回合數增加**：子列一句；答案見 §自己還沒提交的那一筆 的表；編號與摘要由 `list_summaries` 每 20 筆讀一次，一頁最多 5 次；姓名由 `member_directory.accounts` 每 100 個帳號一句。測試鎖住
- 細項指名的人不是這個任務的標記員時，回空的清單、成員是 `null`，不回 `404`，理由同 §端點 的階段
- 「這一輪一筆都沒提交」是單獨的布林值，不從篩選後的筆數推
- 標記員的選項和成員進度表同一條規則，範圍是這一輪全部執行，順序是加入時間舊到新，和成員清單的預設相同。審核員的選項是空的，由 #1531 補

### 排序

規格 03-03 §標記進度 第 10 條、§標記結果 第 40 到 43 條、03-01 §表頭排序。

| 清單     | 可以排的欄位                               | 預設             | 在哪裡排                      |
| :------- | :----------------------------------------- | :--------------- | :---------------------------- |
| 成員進度 | 已完成數、待完成數、平均速度、最後送出時間 | 已完成數，多到少 | service：整張表本來就全部回傳 |
| 標記結果 | 樣本 ID、完成時間                          | 完成時間，新到舊 | 資料庫                        |

- **沒有值的列，兩個方向都排最後**：「未知」的速度、沒有送出過的人與審核員的最後送出時間、還沒完成的樣本。審核員有已完成數與待完成數，照數字和標記員排在一起；規格只有平均速度要分開比
- **平均速度**：有值的標記員在前、有值的審核員在後，各自照方向排，再來才是沒有值的（S245）。單位不同，不比大小。#771 之前沒有人有值，排序由 `result_order.py` 的單元測試以給定的速度驗
- **同分的順序只看不會說出測試集的東西**，不用受保護的 `id`、來源檔的行序或 `dataset_item` 的建立順序：
  - 規則照 #1370：看得到的每一欄依固定的順序比，不隨使用者選的方向變；沒有值在後；全部相同才看隨機的識別碼
  - **成員進度**：角色（標記員、審核員）→ 已完成數（多到少）→ 待完成數（少到多）→ 平均速度（高到低）→ 最後送出時間（新到舊）→ 姓名（`text_key`）→ 狀態（啟用、已停用、已移除）→ 顯示的姓名原字（`exact_key`）→ `task_membership.id`
    - 總數量、進度條與資料不足都由前兩個數字算出，前兩個相同它們就相同，不另外比。#785 接上品質旗標時，把它加在最後送出時間之後
    - 帳號已刪除的人沒有姓名，排在有姓名的後面；原字用他顯示的短碼
    - **不用加入時間**：這張表看不到它。兩個人每一欄都相同時（例如同名、都還沒送出），由 `task_membership.id` 決定。它是隨機的（UUID v4），看不出誰先加入，但每次讀都一樣
  - **標記結果**：標記階段（試標由舊到新、正式標記最後）→ 完成狀態（已完成、草稿、待處理）→ 完成時間（新到舊）→ 樣本 ID → 樣本 ID 原字 → `dataset_item.id`（隨機的 UUID v4）
    - 顯示列號時，樣本 ID 是 `list_position`。階段加列號在同一輪裡唯一，比到那裡就分出來了，後面的用不到；整句用 #1370 的 `sql_order`
    - 顯示 `id` 時，樣本 ID 與原字用存好的兩欄，見下方。**不用清單位置**：這時畫面上看不到它
    - 標記分布統計不放：它是拿答案算的，規格不准拿來排（S491）
    - 文本摘要不比（U7）：不同檔案可以有相同的 `id`，只有這時才輪得到它，不值得為它多存一欄。前面各項全部相同的兩筆由識別碼決定；它是隨機的，看不出原始順序與測試集
  - **同分的測試**：成員進度給每一欄各一對只差那一欄的列，加上同名而每一欄都相同的兩列，把加入時間對調後順序不變；標記結果給 `7` 與 `007`、`A` 與 `a`、兩筆相同的 `id`、都沒完成而一筆有草稿，把清單位置對調後順序不變。兩張表都逐頁或重複讀到相同的順序，兩種資料庫一致
- **S490**：兩份只有測試集不同的資料，以同一顆種子發布，四種排序逐列看得到的內容相同；含完成時間相同的幾筆與看的人自己還沒送出的幾筆
- 標記分布統計、完成狀態、標記階段、文本摘要沒有對應的排序值，送了是 `422`

**樣本 ID 怎麼排**（S489）：排的是畫面上顯示的那一個。

| 整張清單顯示 | 排序用的值                                                                                            |
| :----------- | :---------------------------------------------------------------------------------------------------- |
| 列號         | `task_run_item.list_position`，整數；同號的是不同階段，照上面的同分順序                               |
| `id`         | 存好的排序用字串：整個都是數字的在前、照數值大小，其他的照 #1370 的名稱規則（不分大小寫、中文依筆劃） |

`id` 在 `public_payload` 裡，不能在 SQL 取（P7），也不能每次讀出 20 萬筆來排（P10）。#1338 的 `task_item_search_text` 以「設定版本加資料」為鍵，在發布前就備妥完整的 `id`，也記著這份清單用不用 `id`，既有的一輪也會補。**本單在那張表加兩欄**，由它的 `fill` 一起寫，不另建表、不另做一套補齊；標記結果依這兩欄排，不讀搜尋用的文字：

| 欄位              | 內容                                                        | 用在哪裡             |
| :---------------- | :---------------------------------------------------------- | :------------------- |
| `label_sort_key`  | 畫面上的樣本 ID（最多 200 個碼位加「…」）經 `sample_id_key` | 依樣本 ID 排，與同分 |
| `label_exact_key` | 同一個樣本 ID 經 `exact_key`                                | 同分，在樣本 ID 之後 |

- 兩欄都從**顯示的**樣本 ID 算，不從截斷前的 `id` 算：被截掉的部分看不到，不能決定順序
- 不能把原字接在 `label_sort_key` 後面、只存一欄：依樣本 ID 排時，原字會跟著方向反轉，也會搶在階段、完成狀態與完成時間之前決定同分
- 兩欄不進回應與系統紀錄。`sql_order` 不收文字，顯示 `id` 時的 `ORDER BY` 由 `repository/annotation_results.py` 自己寫，順序照 `result_order.py`，兩欄在 PostgreSQL 標 `COLLATE "C"`
- **平常不會缺**：升級時由 `migrate` 在後端啟動之前跑補齊的指令（#1338 已經這樣接），發布時由 `fill` 寫好。真的缺了，依樣本 ID 排序回明確的錯誤；依完成時間排序照常，缺值的列同分時直接由識別碼決定（U8），順序仍然固定
- **成本**：依完成時間排也要讀完成狀態與這兩欄，比只看完成時間多。U5 的第一次量測就用完整的同分順序，而且兩種清單（列號、`id`）各量一次；超過上限照 U5 停下

### 樣本編號與摘要

`item_summary.py` 照規格 04-01 §文本摘要怎麼來 第 26–29、34 條，讀**凍結在這一輪**的設定版本。用途是輸出的欄位不會被點名，所以連讀都不會讀。

- **編號與摘要一次讀**：沿用 #1338 的 `ItemTextReader.list_summaries(config, items, locale, *, named)`，它取代了 `labels`，每筆回 `ListText(label, summary)`。三個清單的 `sampleId` 都取 `label`；未指派清單不用 `summary`
- **用 `id` 還是位置**：`named` 照 #1338 標記清單的做法，由備妥時存的 `named_by_id` 得到，請求裡不再看整個資料集。整個版本只決定一次的條件不變：每一個檔案的 `id` 都可公開、用途不是輸出，而且每一筆都有值。還沒備妥的顯示位置並留下紀錄；這時依樣本 ID 排序回錯誤（U4）。`dataset_item.id` 只當鍵
- **取不到文字時是 `null`**：#1338 在 `list_summaries` 裡就把沒有文字的摘要換成編號，呼叫端分不出來。拿 `summary == label` 去猜不行：文字剛好等於 `id`，或標題欄位就是 `id` 時，會把真的摘要變成空的。所以本單把退路移到呼叫端：`ListText.summary` 是 `str | None`，`list_summaries` 原樣給 `summarise` 的結果（含沒有任何欄位可讀的那一條路，現在也回編號）；標記清單在組回應時寫 `label if summary is None else summary`，它的回應與測試都不變，本單直接用 `None`
  - 放棄：另加一個只給本單用的讀取函式。同一頁會有兩份讀法，改規則時要改兩處
  - 測試：摘要取不到、摘要的字和 `id` 相同、設定沒有輸入欄位，三種各在兩張清單驗一次
- 截到 1,000 個碼位已經在 `summarise` 裡，端點不再截
- 對話串的「N 筆資料」依請求語言，所以回應帶 `Vary: Accept-Language`

### 答案

`answer_payload.outputs[]` 依那一輪凍結的設定逐一讀，呈現方式由目錄查，統計照呈現方式算：

| 呈現方式    | 現在的輸出類型                           | 統計                                                                  |
| :---------- | :--------------------------------------- | :-------------------------------------------------------------------- |
| `labels`    | `single_label`、`multi_label`            | 每個標籤幾次；階層標籤以完整路徑計                                    |
| `scores`    | `single_dimension`、`multi_dimension`    | 每個維度的平均、母體標準差、平均 ± 1.5 倍標準差；每個分數在上、內或下 |
| `spans`     | `sequence_tagging`、`entity_recognition` | 每個類型幾次                                                          |
| `relations` | `relation_identification`                | 每一種關係字串幾次；原樣保留，不轉成數字摘要                          |
| `text`      | `free_text`                              | 沒有                                                                  |

- **標籤存的是節點的 `id`，畫面要名稱**：`answer_names.py` 從那一輪凍結的設定，把一條路徑換成每一層的名稱；單一標籤存的就是名稱，原樣用。設定凍結在一輪，所以一定找得到；找不到就是資料壞了，同下方的規則。統計以存著的路徑計次，顯示時才換，兩個同名而不同節點的標籤因此不會被加在一起
- 維度的名稱、個數與順序取自設定，不出現 valence、arousal。比上下界時用 `math.isclose`（相對與絕對都是 `1e-9`）視為沒有超過，免得大家分數相同時被判成超出
- 勾了「無法判定」的不計入平均與標準差，另外給一個次數
- 分布依次數由多到少，同次數依設定的順序；關係沒有設定的順序，依第一次出現的位置
- 統計只給數字，文字由前端組：03-03 與 04-01 的寫法不同，算法相同
- 關係字串中間那一段用關係類型，沒有類型時用關係觸發詞的文字
- 存著的答案不符合形狀時，丟例外、回 `500`，log 只有名額識別碼。#1317 在寫入時驗證過，讀到不合的就是資料壞了，不得當成沒有作答
- 測試用平台名單沒有的 `probe_output` 登錄成每一種呈現方式各跑一次

### 標記分布統計

規格 04-01 第 71 條、Q59：審核員清單和標記結果用**同一份算法**，同一筆樣本兩頁的數字相同，寫法各自照自己的頁。那一份 #1478 已經建好、在 `main`，本單直接用：

| 用什麼                                                                                  | 在哪裡                 | 本單怎麼用                                                                                                                          |
| :-------------------------------------------------------------------------------------- | :--------------------- | :---------------------------------------------------------------------------------------------------------------------------------- |
| `LabelNames.path`、`.place`                                                             | `answer_names.py`      | 存著的路徑換成每一層的名稱（找不到是 `LookupError`）；設定的順序                                                                    |
| `OutputTally.add(value, *, bypassed)`                                                   | `answer_statistics.py` | 一份一份加；`relations_by="relation"`，三段都相同才算同一種（審核員清單用 `name`）                                                  |
| `OutputTally.result(*, most_relations, relations_after)`                                | 同上                   | `relations_after` 是本單加的，見 §作答內容的上限                                                                                    |
| `OutputStatistics`（`bypassed`、`labels`、`dimensions`、`relations`、`relation_kinds`） | 同上                   | `LabelCount`、`DimensionStatistics`（`mean`、`std`、`lower`、`upper`）、`RelationCount`（第幾份、那一份裡的第幾筆、次數，沒有文字） |

- **一份一份加的順序就是名額的順序**：`add` 不收名額序號，同次數的關係由加入的先後決定。#1478 的讀法照給的順序送出，所以照名額序號問就好，不必先收齊再排
- **回的數字**：勾了「無法判定」的人數；每個標籤、類型或關係的次數；每個維度的平均、母體標準差、上界與下界（平均 ± 1.5 倍標準差）。都不四捨五入
- **共用到這裡為止**。數字寫幾位、`·` 或換行、自由文字寫什麼，各自照自己的頁；清單只列 10 種、每一段 40 個字，標記結果全部列、不截
- **著色不共用**：標記結果看有沒有超出上下界（紅、藍是方向），04-01 第 73 條看偏差幾個標準差（紅、藍是程度，`answer_tones.py`），規格寫明不要互相套用。在界內或界外的判斷 `band_of` 另放 `answer_bands.py`，只收一個分數與 `DimensionStatistics`，不重算平均
- 給不給看由各自的呼叫端先決定：還沒送出的人那一筆，標記結果不把值交進來（`AnswerReader`），所以也沒有統計
- 1 到 3 個人時母體標準差算不出超過 1.5 倍的人，所以不會有人在界外；只有 1 位標記員的任務（#1406）標準差是 0
- 測試：算法由既有的 `tests/unit/task/test_answer_statistics.py`、`test_answer_names.py` 主責，本單只補 `relations_after`；`test_answer_bands.py` 是新的
- **04-01-S191 由本單補完**：同一個任務、同一筆樣本，以審核員的身分讀清單，以專案負責人的身分讀標記結果，單一標籤比次數，單一維度評分比平均、標準差與上下限

## 作答的形狀

已經建好，本單只讀。定義在字典 `annotation_record` §`answer_payload` 的結構；檢查在 `answer_values.py`、設定的讀法在 `answer_settings.py`、案例在 `backend/tests/contracts/answer_value_cases.json`（#774、#778、#1317）。位置以 Unicode 碼位計，前端的換算也已由 #778 做完；這兩個分頁的回應不帶位置。

- 讀的時候用寬的那一組規則：只確認形狀，不重判當初該不該收。評分的維度名稱取自凍結的設定
- **看的人自己的草稿**以草稿的規則檢查：可以有還沒作答的輸出類型與缺的維度；缺的不列，畫面寫 `—`

## 重新指派與排除

兩個動作都由 `ClosingActionRunner.run` 擁有交易，`task_role` 是專案負責人。

| 順序 | 做什麼                                                                                                         | 不成立時                                                                                         |
| ---: | :------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------- |
|    0 | 排除原因：去掉前後空白後 1 到 500 字、不含 NUL；以任務加名額查出是哪一次執行                                   | `400 TASK_ANNOTATION_EXCLUSION_INVALID`；查不到是 `404`                                          |
|    1 | `hold_task`（#1229：鎖住任務，不動它的更新時間），再確認仍是專案負責人（`run` 第 1、2 步）                     | `404` 或 `403`                                                                                   |
|    2 | `replay`：同樣的請求先前是不是已經成立                                                                         | 成立：不寫、不檢查，回原結果，`200`                                                              |
|    3 | 名額所屬的執行仍在進行（`run` 第 4 步）                                                                        | `409 TASK_ANNOTATION_RUN_CLOSED`                                                                 |
|    4 | 重新指派才做：那個人現在啟用中、角色是標記員，而且同一次執行裡，這一筆樣本沒有別的名額在他名下（已排除的不算） | `409 TASK_ANNOTATION_ASSIGNEE_UNAVAILABLE`                                                       |
|    5 | `SELECT … FOR UPDATE` 那個名額，再讀排除紀錄與有效的標記紀錄；要是「未指派」                                   | `409 TASK_ANNOTATION_SLOT_CHANGED`                                                               |
|    6 | 寫入，加一筆稽核                                                                                               | 唯一限制被撞到也是 `409 TASK_ANNOTATION_SLOT_CHANGED`                                            |
|    7 | 試標的完成檢查、commit、送出計算（`run` 第 6 到 8 步）                                                         | 並行衝突由 `run` 轉成 `409 TASK_ANNOTATION_RUN_CLOSED`，所以它的訊息寫「狀態已改變，請重新載入」 |

- **第 4 步比的是帳號，不是成員資格**：移除後又加回來的人是新的一列，只比成員資格會讓他標到同一筆兩次。`holders(run_id, item_ids)` 回每一筆樣本現在在哪些帳號名下，只看有受派者、沒有排除的名額；能排除的只有未指派的名額，沒有人交過它，所以不必算進來
- **能派給誰**的規則寫成一個函式，清單的選項與第 4 步共用。只看任務裡的成員狀態、不看平台帳號，和發布時的指派相同
- **原因的上限** 500 字是本文定的，見 O5
- **排除紀錄**照 #1147 的五欄寫入。階段、回合、樣本由名額推得；名額的識別碼永遠不變，沒有任何程式會刪除或改它（S226、S228）
- **一個名額只能有一份有效的紀錄**：重新指派在改受派者之前，同一個交易以 `void_live_record` 把那個名額**任何**還有效的紀錄轉成 `abandoned`，草稿與已送出的都算，作者與內容留著。不這樣做，接手的人在左欄會看到「已送出」，存與送都是 `500`（#1317 移交）。已送出的那一種見 §作廢已送出的作答
- 重新指派改受派者與 `updated_at`；退回自誰與原因留著不清
- **重送優先**：先看重送，再做其他檢查。重新指派看名額現在是不是在那個人名下、沒有排除；**他已經提交也算**，照樣回 `200`，因為要的結果成立了。排除看紀錄是不是同一個人、同樣的原因寫的。名額在**別人**名下、已被排除，或排除是別人寫的、原因不同：`409 TASK_ANNOTATION_SLOT_CHANGED`
- **入口的大小**：後端對 JSON 內容的上限是 2 MiB，超過回自己的 `413`；但 Nginx 預設 1 MiB，會先回 HTML 的 `413`。`frontend/nginx.conf` 放寬到 3 MiB 的那一條路徑清單加上 `task-annotation-reassignments` 與 `task-annotation-exclusions`，也寫進 `scripts/tests/nginx-task-limits.test.mjs` 的 `WIDENED`，不然它會失敗。**不動發布的路徑**：`main` 已經給它自己的一段（等 300 秒、維持一般上限），並由同一個測試逐字釘住。驗證：在 compose 對兩條路徑各送一個 1.5 MiB 與一個 2 MiB 加 1 位元組的內容，都得到平台的錯誤外層
- **回應**帶任務現在的狀態，commit 之後另外讀一次，因為 `run` 不說有沒有觸發完成。前端用它判斷試標是不是跟著結束了
- **稽核**：`task_annotation.reassigned`（新的受派者）與 `task_annotation.excluded`，都帶階段與回合、對象是名額；不含樣本、姓名與原因。不寫 `annotation_history_event`：它的 `excluded` 是例外池排除，不是這個
- **任務的更新時間**：經過 `ClosingActionRunner` 的動作只在任務狀態改變時才更新 `task.updated_at`（#1229）。重新指派與排除跟著一樣，不另外更新；排除讓回合結束時照舊更新
- 寫入排除之前先鎖住名額、確認它仍未指派（第 5 步，#1147 移交）
- 成員清單的未完成筆數、概覽的條件都從同一組表算，不必另外通知

### 作廢已送出的作答

審核單位在第一次送出時成立（#1327），主鍵就是名額。那一份作答之後若被作廢，單位還在：接手的人第一次送出時 `ReviewHandOutRepository.add` 會撞到重複的主鍵，得到 `500`；待審也會一直多一個，試標結束不了。

**決定：作廢已送出的紀錄時，它的審核單位在同一個交易一起刪除**，連同審核員還沒送出的決策草稿。名額回到沒有送出過的樣子，接手的人第一次送出時照常成立一個新的單位並重新分派。

| 單位                                       | 怎麼辦                                                                                                                                     |
| :----------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------- |
| 還沒有人送出過審核（`review_version = 0`） | 鎖住單位 → 刪它的決策草稿（有效與失效的都刪，外鍵是 `RESTRICT`）→ 刪單位。沒有通知審核員；他開著的那一筆下一次存草稿會因為單位不在而被拒絕 |
| 已經有人送出過審核                         | **不得作廢**：`slot_actions` 丟 `LookupError`，整筆退回。送出過的審核內容不能刪（觸發器擋），也不能留給另一個人的答案                      |
| 沒有單位                                   | 只有已送出才會有單位，所以是資料壞了，同樣丟 `LookupError`                                                                                 |

- **判斷在 service，資料層只鎖、讀、刪**（backend-agent-rules B1）：`slot_actions` 先以 `live_record` 讀目前有效的紀錄；是已送出的，就用 `ReviewHandOutRepository.lock_run` 鎖執行、`ReviewUnitRepository.lock` 鎖單位（它寫回原值，因為 SQLite 不理會 `FOR UPDATE`），再以 `ReviewUnitRepository.progress` 看有沒有人送出過審核，決定能不能作廢，可以才依序叫 `abandon`、`delete_of`、`discard`。三個都已在 `main`，本單不另寫鎖。這幾步是 `slot_actions` 裡的一個函式 `void_live_record`，#1259 要用時叫它，不直接叫資料層
- 沒有選的做法：把單位留著、清掉審核員。單位的定義是「第一次送出就成立」，完成檢查、清單與負荷都照這個定義數；留一個沒有作答的單位，每一處都要另外排除它。字典也寫明作廢的紀錄沒有單位
- **產品走得到的路上不會發生**：端點只收「未指派」的名額，而狀態的順序是已送出先於未指派；已送出的作業不能改派（規格 §未指派的標記作業 第 13 條）。寫入函式仍然要處理，因為之後的功能會用它（#1259）
- 草稿作廢不碰單位：沒有送出過就沒有單位
- 標記歷程的事件不刪不改；IAA 只讀目前已送出的，所以不會讀到作廢的那一份
- **測試**：`IT/test_annotation_reassignment_voided.py`，兩種資料庫。甲真的送出 → 直接準備成沒有受派者 → 以 `slot_actions` 的寫入步驟作廢並派給乙 → 乙真的存草稿、送出。斷言：每一步都是 `2xx`；名額恰好一個單位、待審、有審核員；甲的那一份是 `abandoned`、內容不變；甲那一輪的決策草稿找不到；`assert_review_counts_hold` 成立。另跑：審核員真的送出過審核的（`updateReviewSubmission`），整筆退回、一列都沒有變；作廢兩次再送出；經端點是 `409 TASK_ANNOTATION_SLOT_CHANGED`

### 名額的位置（#1483）

#1483 在 `task_annotation_assignment` 加 `open_position`：還等著送出時是清單位置，送出或排除之後是空的，給標記員找下一筆用。兩張都改這張表，沒有先後：

| 本單的寫入               | 位置                               |
| :----------------------- | :--------------------------------- |
| 排除                     | 同一句或同一個交易寫成空的         |
| 作廢已送出的紀錄         | 寫回 `task_run_item.list_position` |
| 退回、作廢草稿、改受派者 | 不動：位置跟著名額，不跟著人       |

**後合併的那一張維護它**。#1483 先合併：上表由本單做，測試加它的 `assert_open_positions`。本單先合併：#1483 自己在 1.3 補上這兩處，它的遷移依目前的狀態補值，已經涵蓋作廢後改派與已排除。兩張的遷移都接在合併時唯一的 head 後面。

### 退回時記下是誰

`release_unsubmitted` 在把受派者改成空值的**同一句** `UPDATE` 寫 `released_from_membership_id`（原本的受派者）與 `release_reason`（`lapse.kind`）。先停用再移除時，移除那一次他手上已經沒有名額，所以自然仍是「成員已停用」。本單上線之前退回的兩欄都是空值，畫面寫「未知」（決定 4），migration 不猜。

### 並行

鎖的順序只有一個，就是 `backend-modules.mdx` §已知限制 的那張表（#1319、#1229）：**任務 → 成員資格 → 名額 → 作答紀錄 → 執行 → 審核單位 → 決策草稿與修訂**，可以跳過，不可以倒過來。本單的每一個寫入（數字是先後）：

| 誰寫                     | 任務 | 成員資格 | 名額                | 紀錄        | 執行         | 單位 | 草稿                    |
| :----------------------- | :--- | :------- | :------------------ | :---------- | :----------- | :--- | :---------------------- |
| 重新指派，產品走得到的   | 1    | —        | 2                   | 3 通常 0 列 | —            | —    | —                       |
| 重新指派並作廢已送出的   | 1    | —        | 2                   | 3           | 4 `lock_run` | 5    | 6，接著刪已經鎖住的單位 |
| 排除                     | 1    | —        | 2                   | —           | —            | —    | —                       |
| 退回（停用、移除標記員） | 1    | 2 那一位 | 3 他的全部，依 `id` | 4           | —            | —    | —                       |

- **不會繞成一圈**：每一列都由左往右。第 5、6 步之後再刪單位，動的是自己已經鎖住的那一列，不等別人；要動那幾份草稿的人得先拿到同一個單位
- **看不見的鎖**：改受派者與寫來源成員時，外鍵在成員資格拿 `KEY SHARE`，排在名額之後。所有人對成員資格用的都是 `FOR NO KEY UPDATE`，兩者不衝突；不得有人改成 `FOR UPDATE`。排除紀錄與稽核指到 `users` 的外鍵可能要等正在改 Email 或刪除帳號的人；那些交易只在 `account` 模組裡，不會回頭要任務或名額，所以等得到。現在的每一筆稽核也是這樣
- **先拿執行再碰單位**：背景的分派也是這個順序，所以不會把正在刪的單位分出去；拿到執行之後不再要任務、成員資格或名額
- 排除之後的完成檢查寫回合與 IAA 的工作，排在全部的後面，和收尾動作原本就有的相同
- 送出審核（#1229 的 `lock_for_review`）也先鎖任務，所以和作廢不會同時進行；作廢在鎖住單位之後才看有沒有人審過
- 那張表已有本單的一列，只寫了任務與名額；實作時把那一列換成上表

| 同時發生                                       | 結果                                                                                                                                                                                      |
| :--------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 兩位負責人處理同一筆                           | 後到的等任務的鎖，之後的每一句都看得到先到的結果：`409 TASK_ANNOTATION_SLOT_CHANGED`，什麼都沒寫。選了同一個人時見 P3                                                                     |
| 選的人同時被停用或移除                         | 成員異動也鎖任務。停用在先：第 4 步拒絕。重新指派在先：接著的停用會把這個名額一起退回，來源成員變成新的那個人                                                                             |
| 選的人同時在提交別的作業                       | 提交不鎖任務，只鎖自己的成員列與自己的名額；這個名額還不是他的，兩邊不會互相等。改受派者時外鍵只拿成員列的 `KEY SHARE`，和提交改 `last_activity_at` 不衝突                                |
| 舊分頁儲存或送出一個已經被退回的名額           | `AnnotationWriteService` 鎖住名額之後再問一次受派者是不是自己，不是就回找不到；兩邊都先鎖名額，不會交錯                                                                                   |
| 作廢已送出的，同時審核員在存那個單位的決策草稿 | 草稿先：作廢等單位，之後連那一份一起刪。作廢先：存草稿的人鎖不到單位，被拒絕                                                                                                              |
| 作廢已送出的，同時背景在分派同一次執行         | 兩邊都先鎖執行，整筆先後執行                                                                                                                                                              |
| 排除是最後一件事，同時有人審完最後一個         | 兩個都經過 `run`，後到的看到全部做完，只轉換一次。必跑 `assert_two_last_actions_complete_once`；重送必跑 `assert_last_action_replays`                                                     |
| 回合結束、任務完成或退回草稿                   | 未指派又沒排除的名額會擋住試標完成與結案，退回草稿只能從等待 IAA 確認開始，所以正常流程裡名額一定先被處理掉，會得到 `TASK_ANNOTATION_SLOT_CHANGED`。`TASK_ANNOTATION_RUN_CLOSED` 是第二道 |

SQLite 只有一個寫入者，上面都是整筆先後執行。兩種資料庫都跑，PostgreSQL 用兩條真的連線。

## 審核單位的狀態

`unit_state(assignment_id)`（`repository/review_units.py`）回一段 SQL 運算式，值是 `pending`、`disputed`、`finalized`，掛在 `REVIEW_PROGRESS` 的 Protocol 上。結果表、細項、審核狀態的篩選都用它，所以篩選 20 萬筆是資料庫的工作，不必逐筆問。本單**不另寫**狀態的來源，也不改它的條件。

- 只對已送出的名額有意義。#1229 之後三種狀態都是真的：全部通過是已定稿，有修正或無法裁決是爭議中
- **爭議項的個數**：規格要「待仲裁」與「最終例外待處置」兩個數，`ReviewCounts` 只有後者。本單加必填的 `arbitration_items`：
  - 用 #1350 數爭議池的那一句，範圍是這一個階段；#1259 在本單之前，所以它一定已在（V29）
  - 03-03-S253 由本單以真的爭議、裁定與處置整條驗：待仲裁與例外待處置都不是零，處置之後減少
- 契約檢查用 `tests/support/closing.py` 的 `assert_review_counts_hold`，本單加：結果表每一份的狀態數起來等於摘要的四個數
- 審核員在成員進度表的三個數字由本單做，見 §數字

### 給後面的位置

只寫接在哪裡，本單不為它們做任何東西。

| 誰           | 接在哪裡                                                                                                                                                      |
| :----------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| #1350        | 裁定過的單位由 `unit_state` 變成已定稿，逐份的狀態與已定稿、爭議中的個數都不必改本單；待仲裁的個數見上                                                        |
| #1259、#1517 | 已在：裁定與例外池各有自己的端點，不放進進度的回應；兩塊依序放在成員進度表與細項之間                                                                          |
| #1531        | 歷程加在結果表子列的 schema；審核員篩選的選項                                                                                                                 |
| #1260        | 自己的端點與自己的分頁。讀答案要經過 `AnswerReader`；它是背景工作時，要另外決定怎麼建立看的人。**它的說明區是第一個看得到排除紀錄的地方**（S226、S229、S230） |
| #771、#785   | 填速度、剩餘時間與風險等級，欄位已經在回應裡、現在是 `null`                                                                                                   |

## 資料量

以 20 萬筆樣本、每筆 3 個名額（60 萬個名額、47 萬份紀錄）的假資料量過，SQL 是手寫的原型，2026-12-23。**當時主機很忙，平均負載 25 到 60**，所以只能看量級，不能當驗收數字。

| 讀取                                                   | PostgreSQL 16 |                     SQLite，現在的索引 | SQLite，加了新索引 | 用到的索引                                                                                     |
| :----------------------------------------------------- | ------------: | -------------------------------------: | -----------------: | :--------------------------------------------------------------------------------------------- |
| 一次執行的合計                                         | 0.3 到 0.7 秒 |                            1.8 到 6 秒 |      2.1 到 2.3 秒 | 名額的三欄唯一鍵、新索引                                                                       |
| 每位成員的合計                                         |   1.8 到 5 秒 |                         **6 到 50 秒** |      4.7 到 5.2 秒 | `(task_id, assignee_membership_id)`、新索引                                                    |
| 結果表，有篩選；**加了排序之後，沒有篩選的也走這一條** |     2 到 5 秒 |                             4 到 11 秒 |       4.6 到 10 秒 | 名額的 `(task_run_id, dataset_item_id, slot_no)`、新索引                                       |
| 結果表，依列號排、沒有篩選                             | 0.9 到 2.3 秒 | 第一頁馬上，後面與總筆數 0.8 到 2.1 秒 |               相同 | `task_run_item (task_run_id, list_position)`、名額的 `(task_run_id, dataset_item_id, slot_no)` |
| 未指派，第 25,000 筆起                                 |        0.1 秒 |                                 0.1 秒 |               相同 | `(task_id, assignee_membership_id)`，受派者是空值                                              |
| 一位成員的細項，翻到很後面                             |        0.2 秒 |                          0.2 到 0.5 秒 |               相同 | 同上                                                                                           |

- **加一個索引** `ix_annotation_record_run_assignment_status_submitted`：`annotation_record (run_id, assignment_id, status, submitted_at) WHERE status <> 'abandoned'`。數名額時只需要狀態與時間，沒有它，SQLite 每一份都要把整份答案讀進來才找得到這兩欄。PostgreSQL 看不出一致的差別。代價是每次存草稿與提交多寫一個索引；沒有選的做法是在名額上另存一份狀態，那會有兩個真相。上表是 2026-12-23 的數字，之後 #1229 改了合計的合併寫法，所以第一次量測**有、沒有這個索引各量一次**：沒有它也都在上限內就回報，可以不加
- **預設依完成時間排之後，每一次打開都要先彙總全部名額**，才知道哪一筆最晚完成；原本沒有篩選就不必彙總的捷徑，只剩依列號排時用得上。SQLite 上 600,000 個名額原型量到 4.6 到 10 秒，貼著 10 秒的上限，**是本單最大的效能風險**，要最先量。超過就停下來回報；那時的選擇是在 `task_run_item` 存一份完成時間，由送出、排除與退回維護
- 有篩選時，總筆數和那一頁用同一句（`count(*) OVER ()`）；頁碼超過而沒有列時才補問一次
- **SQLite 上，讀取期間別人的寫入要等**（`read_snapshot` 的既有限制），#1199 把等待上限改成 30 秒。所以慢的讀取不只是自己慢
- **上限與量測**（clarification Q2）：每一次讀取，PostgreSQL 5 秒、SQLite 10 秒。在**閒置的** 1 GB、2 顆 CPU 容器裡量，新索引建好之後、做畫面之前：

  | 大小           | 資料                            |
  | :------------- | :------------------------------ |
  | 200,000 個名額 | 正式標記，200,000 筆樣本各 1 個 |
  | 600,000 個名額 | 試標，200,000 筆樣本各 3 個     |

  沿用 `scripts/measure-annotation-reads.mjs` 與 `tests/support/annotation_volume.py`，加本單的案例，不另寫量測。六個讀取端點都量：沒有篩選、篩選最重的組合、每一種排序、第一頁與最後一頁；量整個請求，不只量 SQL，另記回應的大小。任何一個超過就停下來回報，不自己調上限、改規格或存計數

- **在哪裡量、怎麼算**：只在 GitHub 的機器（`ubuntu-latest`，後端限 1 GB、2 顆 CPU）量，不用開發者的電腦；每一個案例量好幾輪，**最慢的一次**算數。PostgreSQL 量 `new`（剛發布、還沒有統計）與 `worked` 兩種狀態，並另以 `--kept-plans` 跑一輪：那時每一句都用不看值的計畫，正式環境偶爾會自己選到它
- **查詢怎麼寫**（#1478、#1229 踩過的）：
  - 部分索引條件裡的字用 `app.core.db.constant` 寫進句子，不當參數；參數化時 PostgreSQL 留下的計畫用不到那個索引，一次搜尋曾經要 17 分鐘。`tests/lint/test_partial_index_conditions.py` 會擋
  - 已經知道是哪一次執行時，名額與紀錄的合併不比 `task_id`：外鍵已經保證，比了之後，剛發布時每個名額都會重找整個任務。合併照 `slot_states.py` 與 #1229 的 `slot_counts`
  - 排除表只有 `assignment_id`，不從它出發，也不整張合併；由名額逐一以唯一鍵查（#1479 §單位的個數）
  - 清單位置、名額序號與作者用整把鍵查，或先把這一頁選出來再合併，不寫成「每一列走一遍整次執行」
- **計畫的自動測試**：`tests/integration/task/test_annotation_results_plans.py` 用 `tests/support/query_plans.py` 檢查本單的每一句：不從頭讀大表（`whole_tables`），在不看值的計畫下（`rows_visited(generic=True)`）走過的列數和這次執行的大小成正比，SQLite 沒有每一列走一遍整次執行（`run_walked_per_row`）
- **寫入等得到**：一個 SQLite 的整合測試讓標記結果的讀取在快照裡停 6 秒，同時送一次重新指派；它要在 30 秒內成立，不得回「資料庫忙碌」。量測時另外在 600,000 個名額上，讀取進行中送一次寫入，同樣要在 30 秒內成立
- 一頁最多 100 筆樣本，一筆最多 1 MB（#1199 的上限），所以文字每 20 筆讀一批、挑完就丟，不會一次放 100 MB。摘要在回應裡截到 1,000 個碼位
- **答案不截**；一個回應最多 8 MiB 的作答內容，其餘由第二個請求讀，見 §作答內容的上限
- **最大的合法作答**另外量：每份 5 MiB，一頁 100 筆、每筆 20 份，加一筆樣本 20 份全是不同的關係，沿用 `review-large` 的資料。同時 4 個人讀同一頁，另有 2 位專案負責人與 1 位審核員同時讀那一筆（同一個名額）。一頁仍在上表的 5 秒與 10 秒內；一筆樣本自己算的上限是 20 秒，和 #1478 相同，低於寫入願意等的 30 秒；三個人的每一個請求都在 25 秒內得到內容或「忙碌」，再試之後都讀得到；後端的記憶體最多 700 MB，沒有被系統停掉。超過就停下來回報
- **瀏覽器也量**：同一份資料，以 Chromium 打開那一頁、捲到底；再把視窗開到 1470×6000，看得到的樣本全部展開（每一筆 20 份各 5 MiB），等都讀完，在一格標記值與一格統計各按 5 次「下一頁」，最後捲回最上面。分頁的 JavaScript 記憶體（強制回收之後）最多 300 MB，沒有超過 1 秒的長工作

## 關鍵情境

共同的前段：沒登入 `401`；沒有生效的角色 `404`；只有標記員 `403`；兩個動作不是專案負責人 `403`，先於讀 body。以下從通過授權畫起。

### Scenario: 停用標記員保留已提交、退回未提交

```mermaid
sequenceDiagram
  participant Client
  participant Router as update_task_membership_status
  participant M as TaskMemberService
  participant W as AnnotatorWorkRelease
  participant DB
  Client->>Router: PATCH …（disabled）
  Router->>M: set_status(grant, …)
  M->>DB: 鎖住任務，改成員狀態
  M->>W: release(db, lapse)
  W->>DB: 鎖他的名額；草稿轉 abandoned
  W->>DB: 沒有提交的名額：受派者 → 空值，來源成員 → 他，原因 → disabled（同一句）
  M->>DB: COMMIT
  M-->>Client: 200
```

### Scenario: 重新指派只能給啟用中的標記員

```mermaid
sequenceDiagram
  participant Client
  participant Router as create_task_annotation_reassignment
  participant S as TaskSlotActionService
  participant R as ClosingActionRunner
  participant DB
  Client->>Router: POST …/task-annotation-reassignments（assignmentId、membershipId）
  Router->>S: reassign(grant, request)
  S->>DB: 名額屬於哪一次執行
  opt 這個任務沒有這個名額
    S-->>Client: 404
  end
  S->>R: run(action, write, replay)
  R->>DB: 鎖住任務，再確認仍是專案負責人
  R->>S: replay
  alt 已經在那個人名下
    R->>DB: ROLLBACK
    R-->>S: 原結果
    S-->>Client: 200
  else 執行已經結束
    R->>DB: ROLLBACK
    R-->>Client: 409 TASK_ANNOTATION_RUN_CLOSED
  else 繼續
    R->>S: write(locked)
    S->>DB: 那個人的狀態、角色，和同一筆樣本的其他名額
    alt 不能派給他
      S-->>Client: 409 TASK_ANNOTATION_ASSIGNEE_UNAVAILABLE（ROLLBACK）
    else 名額不是未指派
      S->>DB: SELECT … FOR UPDATE
      S-->>Client: 409 TASK_ANNOTATION_SLOT_CHANGED（ROLLBACK）
    else 成立
      S->>DB: SELECT … FOR UPDATE、改受派者、一筆稽核
      R->>DB: 完成檢查（不會成立）、COMMIT
      S-->>Client: 201
    end
  end
```

### Scenario: 排除保留五項資訊

```mermaid
sequenceDiagram
  participant Client
  participant Router as create_task_annotation_exclusion
  participant S as TaskSlotActionService
  participant R as ClosingActionRunner
  participant DB
  participant Q as 佇列 scoring
  Client->>Router: POST …/task-annotation-exclusions（assignmentId、reason）
  Router->>S: exclude(grant, request)
  opt 原因是空的、太長或有不能保存的字元
    S-->>Client: 400 TASK_ANNOTATION_EXCLUSION_INVALID
  end
  S->>R: run(action, write, replay)
  R->>DB: 鎖住任務，再確認仍是專案負責人
  R->>S: replay
  alt 同一個人、同樣的原因已經排除過
    S-->>Client: 200（ROLLBACK，不重複寫）
  else 別人處理過，或原因不同
    S-->>Client: 409 TASK_ANNOTATION_SLOT_CHANGED（ROLLBACK）
  else 仍是未指派
    R->>S: write(locked)
    S->>DB: SELECT … FOR UPDATE、排除紀錄（排除者、時間、原因、名額）、一筆稽核
    R->>DB: 完成檢查
    opt 試標的五條都滿足
      R->>DB: 回合結束、等待 IAA 確認、一份計算工作
    end
    R->>DB: COMMIT（全部一起）
    opt 有完成
      R->>Q: dispatch
    end
    S->>DB: 任務現在的狀態
    S-->>Client: 201（taskStatus）
  end
```

### Scenario: 回合切換換掉整個區塊

```mermaid
sequenceDiagram
  participant Client
  participant Router as get_task_annotation_progress
  participant S as TaskAnnotationProgressService
  participant A as AnswerReader
  participant P as RunProgressReader
  participant DB
  Client->>Router: GET …/task-annotation-progress?stage=r1
  Router->>S: get(grant, "r1", sort)
  S->>DB: read_snapshot 開始
  S->>A: open(grant)
  A->>DB: 再讀一次角色
  opt 已經沒有角色，或只剩標記員
    A-->>Client: 404 或 403
  end
  S->>DB: 目前這一輪、全部回合與結果
  S->>P: read(task_id, R1 的執行)
  P->>DB: slot_counts、counts
  S->>DB: 每位成員的合計（同一次執行）
  S->>DB: 姓名
  S->>S: 一筆都沒提交時，審核四項是 null
  S-->>Client: 200（全部是 R1 的；沒有目前這一輪時 stage 是 null）
```

### Scenario: 標記結果表是兩層

```mermaid
sequenceDiagram
  participant Client
  participant Router as list_task_annotation_results
  participant S as TaskAnnotationResultsService
  participant A as AnswerReader
  participant T as ItemTextReader
  participant DB
  Client->>Router: GET …/task-annotation-results?五個條件&limit&offset
  Router->>S: list(grant, filters, sort, limit, offset)
  S->>DB: read_snapshot 開始
  S->>A: open(grant)
  S->>DB: 目前這一輪、有沒有任何提交
  S->>DB: 一頁樣本與總筆數（條件、排序都在 SQL）
  S->>DB: 這一頁的子列：狀態、時間、審核狀態，沒有內容
  S->>A: read(viewer, 這一輪凍結的設定, 這一頁的樣本, 已提交的單位)
  A->>DB: ANSWER_POLICY.withheld：自己還沒提交的是哪幾筆
  A->>DB: 讀其餘的，status = 'submitted'，照順序一批 16 份，讀到 8 MiB 就停
  opt 有先不顯示的樣本
    A->>DB: own_answers：他自己的有效紀錄，同一段分批程式
  end
  S->>DB: 備妥時存的 named_by_id
  S->>T: list_summaries(凍結的設定, 這一頁的樣本, named)
  T->>DB: 點名的公開欄位
  S->>S: 依呈現方式算分布與上下界
  S-->>Client: 200（草稿只有狀態，審核狀態是 null）
```

成員標記細項（S249–S251）走同一條路，差別只在「一頁已提交的名額」換掉前兩句，也不算分布。

## 測試

55 列（S224–S234、S243–S246、S248–S254、S298、S301–S304、S306、S308–S310、S330、S394–S399、S419、S484–S495、S514–S517）加 9 條 partial。後端整合測試用真的路由、兩種資料庫。「產品」是用產品的操作做出資料；「準備」是把資料直接寫進既有的表。#1317 之後標記員真的能送出，所以**標「準備」而只差提交的列，e2e 一律改用真的儲存與送出**（`e2e` 與 `tests/support/annotation_writes.py` 已有）；審核也一樣：後端用 `tests/support/review_sending.py`、e2e 用 `e2e/shared/annotation-review.ts` 的 `sendReview`（#1229）。仍要準備的只有結束的回合、S226、S229、S230 與大量資料。

| 列                                       | 主責層與資料                                                                               | 測什麼                                                                                                                                                     |
| :--------------------------------------- | :----------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S224、S228、S231                         | e2e；產品                                                                                  | 停用一位標記員，看欄位、沒有撤回入口、各塊的順序                                                                                                           |
| S232                                     | e2e；**準備**：到第二個回合與正式標記要先有完成的回合                                      | 切換回合，整塊換掉                                                                                                                                         |
| S225                                     | e2e 主責選單裡有誰；integration 管名單與直接送出；產品                                     | 停用、已移除、審核員、已有同一筆、移除後加回來的人都不能選，直接送也被拒絕                                                                                 |
| S226                                     | integration；產品的排除，**在資料庫看**                                                    | 送出排除之後讀那一列：排除者、時間、原因、名額；由名額推出階段、回合與樣本。沒有任何端點回傳它                                                             |
| S227                                     | integration；**準備**                                                                      | 有提交又有排除：分母、分布都不含；IAA 那一半 #1419 已驗                                                                                                    |
| S229、S230                               | integration；**準備**，產品永遠做不出來（矛盾 1），**在資料庫看**                          | 直接寫出「排除加未指派」「排除加已提交」兩種名額，以狀態運算式讀回來都是已排除，排除那一列還在；另跑排除、提交、受派者、草稿的全部組合，兩種資料庫結果相同 |
| S233、S234、S253、S254                   | e2e 主責：畫面上的名稱、順序、單位與數字；integration 管數字一致，不標編號；**準備**       | 摘要、概覽、成員管理、結果表四處對同一份資料一致；四項與六項分開、沒有相加                                                                                 |
| 審核員那幾列                             | integration；審核真的送出（#1229）                                                         | 0 與有值、停用而送出過審核的、沒有人接手的、三種核對                                                                                                       |
| 03-02-S254                               | integration；產品                                                                          | 標記結果的六個讀取：受保護欄位的內容與名稱、審查結果、審查依據、證明文件，專案負責人、審核員與標記員各讀一次，連同標頭、錯誤與紀錄檔                       |
| 04-01-S191                               | integration；產品                                                                          | 審核員清單與標記結果同一筆的次數、平均、標準差與上下限；清單那一側 #1478 已驗                                                                              |
| S514、S515、S516、S517                   | e2e 主責；S516 (4) 另由 integration 管版本                                                 | 格子裡分頁與靠上、忙碌與沒讀到只影響那一格、「無法判定 (Bypass)」的字                                                                                      |
| S243、S244、S248、S487、S419 (3)         | e2e 管欄位與表頭，integration 管順序；**用真的送出**                                       | 欄位、預設排序、換排序、`資料不足`；改過再送時間不變                                                                                                       |
| S245                                     | unit（給定四個速度）；依真的速度 → #771                                                    | 乙、甲、丁、丙；反方向是甲、乙、丁、丙                                                                                                                     |
| S488、S489、S490、S491                   | S488、S491 由 e2e 主責（點表頭、哪幾個可以點）；S489、S490 由 integration 主責，兩種資料庫 | 見 §排序；25 筆、每頁 20 筆；`10`、`2`、`b1`、`A3`                                                                                                         |
| S484、S485、S486、S492、S493、S494、S495 | e2e；元件的行為由 #1369 的元件測試主責                                                     | 五顆篩選、多選的字、手機的排序、聽得到、重新整理、無效的網址                                                                                               |
| S394–S399                                | S394 到 S398 由 e2e 主責（字與顏色）；integration 管回應裡有什麼，並主責 S399              | 兩種角色；自己的草稿看得到、沒有 `band`；別人的整個不在回應裡；兩位負責人的進度數字相同                                                                    |
| S246、S249、S250、S251、S330             | e2e；S330 用產品，其餘**準備**                                                             | 展開、欄位、分頁獨立、換人回第 1 頁、剛加入的人                                                                                                            |
| S252、S309                               | e2e；產品                                                                                  | 草稿任務，與剛發布還沒提交的任務                                                                                                                           |
| S298、S302、S308                         | e2e；S298、S308 只要發布過，S302 **準備**                                                  | 篩選列、階段欄、沒有操作按鈕                                                                                                                               |
| S301、S303、S304、S306、S310             | unit 管統計與上下界，e2e 管畫面；**準備**                                                  | 每一種呈現方式與好幾種輸出類型；S303 至少四位標記員                                                                                                        |
| S28、S72、S335                           | e2e；產品                                                                                  | 兩組參數互不影響；網址只有識別碼與座標                                                                                                                     |
| S155                                     | integration；**準備**                                                                      | 改輸出類型、發布、提交之後，結果只列目前三組選擇的類型                                                                                                     |
| S179                                     | integration；提交的那一筆**準備**，停用用產品                                              | 已提交的仍在合計與成員進度表；他不在可以派的名單                                                                                                           |

- 準備資料：作答用真的 `updateAnnotationSubmission`；審核狀態用真的 `updateReviewSubmission`，全部通過得到 `finalized`，有修正得到 `disputed`
- S226、S229、S230 規格寫「查看那一筆」，但這一頁沒有看得到已排除作業的地方。`acceptance.md` 要寫明是用資料庫與狀態運算式驗的，並移交 #1260 在說明區看一次
- 一頁 100 筆、每筆 3 位標記員（300 份一般大小的答案）的標記結果回 `200`，答案一份不少，沒有任何一筆被標
- 放不下的：一頁、一筆樣本、一份作答合起來，和直接從資料庫算的完全相同；被藏起來的樣本兩個新端點都拿不到別人的內容
- 摘要與編號的截斷由 #1279、#773 的測試主責，本單只驗端點有接上：一筆超長的各一次
- 樣本編號：同一個版本有兩個檔案，只有一個的 `id` 受保護時，未指派清單、細項與標記結果的每一列都是位置；兩個都可公開而且每一筆都有值時，每一列都是 `id`；有一筆沒有值，或用途是輸出時，每一列都是位置
- 沒有選階段時的預設：試標中、等待 IAA 確認、正式標記中、已完成各一次，後兩種是 `official`
- #1147 的 `test_iaa_isolation.py` 逐字比對介面描述裡含 `iaa` 的名稱，而且連個數都算：`TaskStageData.iaaStatus` 是第二個，名單要加一筆，並斷言它只在這兩個 schema。主規格 `iaa-calculation` 的那一條由 specs 改
- 讀到一半有人提交、排除、停用或發布：各跑一次，合計與各列仍相等（沿用 `test_task_overview_snapshot.py` 的做法）
- 並行：上方表格的前四列，加 #1147 的兩個共用斷言
- 授權：S10 的八種情形乘八個端點；兩個動作另加審核員、審核員兼標記員、等鎖時被移除的負責人，都沒有任何一列改變

## 常駐文件異動

六份常駐文件現在和 `main` 相同，沒有本單的內容。`tasks.md` 群組 1 照這一節寫成「規劃中」，之後由寫那段程式的 task 依實作校正。原本寫好的一版在 `46a13ade7` 的 `docs/diagrams/architecture/`，可以當底稿；和本文不同的以本文為準。

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`、`docs/diagrams/architecture/data-table-dictionary.mdx`、`docs/diagrams/architecture/database-schema.er.json`

| 文件與節                                                  | 異動     | 寫什麼                                                                                                                                                                          |
| :-------------------------------------------------------- | :------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `backend-modules.mdx` §03-03 標記進度與標記結果（規劃中） | 新增     | §分層與類別 的表與類別圖、答案的唯一出口、兩個動作的順序、數字的來源、作答內容的上限、共用的讀作答程式，與「標記結果表是兩層」的時序圖                                          |
| `backend-modules.mdx` §模組一覽                           | 修改     | 八個端點                                                                                                                                                                        |
| `backend-modules.mdx` §預期的跨模組呼叫                   | 修改     | `task` → `dataset` 多兩個用途：讀公開欄位的值、問某一欄是不是都可公開而且都有值                                                                                                 |
| `backend-modules.mdx` §已知限制                           | 修改     | 上鎖順序表裡本單的那一列換成 §並行 的四列；審核員清單那一節的檔案路徑照 §讀作答的共用程式                                                                                       |
| 字典 `task_annotation_assignment`                         | 修改     | 兩欄，見 §資料模型異動；「寫入者」加上退回時同一句寫來源與原因、重新指派由專案負責人；「不可變」的例外加上這兩欄                                                                |
| 字典 `task_item_search_text`                              | 修改     | 兩欄；「讀取權限」加上：標記結果的排序只用 `label_` 開頭的兩欄，不讀 `search_text`                                                                                              |
| 字典 `annotation_record`                                  | 修改     | 一個部分索引                                                                                                                                                                    |
| 字典 `annotation_review_unit`、`annotation_review_draft`  | 修改     | 「保留」加一個例外：名額上已送出的作答被作廢時，還沒有人送出過審核的單位和它的決策草稿在同一個交易刪除，接手的人第一次送出再成立一列；送出過審核的不得作廢                      |
| 字典 §關聯與限制                                          | 新增三列 | 資料庫擋：排序用的兩欄同時有或同時沒有；退回自誰與原因成對。應用層擋：退回自誰和名額同一個任務（單欄 FK 只保證那個成員資格存在，寫入時抄的是名額原本的受派者，那一欄有複合 FK） |
| 字典的統計、ER                                            | 修改     | 欄位多 4 個、單欄 FK 多 1 個、「本專案新增的欄位」多 2 個、資料庫擋的限制多 2 條、應用層多 1 條；總數照寫的時候的 `main` 重新數，#1229、#1350、#1483 都會動到                   |
| 每一份的 §決策紀錄                                        | 新增     | 各一列                                                                                                                                                                          |

`error-codes.mdx` 與 `endpoint-authorization.mdx` 的異動寫在 `api-contract.md`，`frontend-routes.mdx` 的寫在 `ui-design.md`。

## 資料模型異動

- 字典：`docs/diagrams/architecture/data-table-dictionary.mdx`
- ER：`docs/diagrams/architecture/database-schema.er.json`

| 表                           | 異動               | 欄位／索引                                                                                                                                                                                              | 波及的表                                                    | Alembic migration 可逆                                                                                                          | SQLite 與 PostgreSQL 的差異                                                                                                                                                                                       |
| :--------------------------- | :----------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :---------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------ | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `task_annotation_assignment` | 加兩欄             | `released_from_membership_id` `uuid` 可空、單欄 FK → `task_membership.id`、RESTRICT；`release_reason` `varchar(16)` 可空、CHECK 限 `disabled`／`removed`；CHECK 兩欄同時為空或同時非空。不加索引        | `task_membership`（被參照，結構不變）；指向名額的子表都不變 | 可以：兩句 `DROP COLUMN`，先拿掉 `release_reason`。已經記下的來源成員與原因會遺失、補不回來，之後又寫「未知」；其他資料不受影響 | 同樣是 `ADD COLUMN`，不重建表。名額被別的表以 RESTRICT 指向又有列，SQLite 加不了複合 FK，所以用單欄。加欄、兩個 CHECK、FK 與拿掉欄位都在 SQLite 3.45 試過；FK 名稱的比對照 `task.current_run_cycle_id` 的寫法處理 |
| `task_annotation_exclusion`  | 開始寫入，不改結構 | 照 #1147 的五欄                                                                                                                                                                                         | 無                                                          | 不需要；但從這時起，降到 #1147 之前會遺失排除證據                                                                               | 無                                                                                                                                                                                                                |
| `annotation_record`          | 加一個索引         | 部分索引 `ix_annotation_record_run_assignment_status_submitted`（`run_id`、`assignment_id`、`status`、`submitted_at`，`status <> 'abandoned'`）。`answer_payload` 的 `value` 鍵名寫進字典，不是結構異動 | 無                                                          | 可以：`DROP INDEX`，沒有資料遺失                                                                                                | 兩邊同一句 `CREATE INDEX … WHERE`。建立時會擋住寫入，47 萬份連同另一個試用的索引約 4 秒                                                                                                                           |

一個 revision，接在合併時唯一的 head 之後（`main` 今天是 `b7e2c94d1a60`；#1229 會變成 `9c1e5b7a3d42`，#1350、#1483 也各會加一個）。既有資料不補值。

另有兩欄（O7、U3 已採用）：`task_item_search_text` 的 `label_sort_key` 與 `label_exact_key`，都是 `text` 可空，CHECK 兩欄同時為空或同時非空；空值是「這份清單顯示列號」或還沒補，由 `named_by_id` 分。降級拿掉兩欄，值可以重算。既有的列由 #1338 的補齊指令重算。`annotation_review_unit`、`annotation_review_draft` 的結構不變，只是開始有刪除。

表數不變，索引不計數；字典的總數見 §常駐文件異動。

## 給使用者的介面說明

`app/core/` 只在 `audit_registry.py` 多兩個動作，不加函式。

| 項目           | `task_annotation.reassigned`、`task_annotation.excluded`                               |
| :------------- | :------------------------------------------------------------------------------------- |
| 例外歸哪一類   | `AuditEntryError`：程式寫了沒登錄的動作或欄位，伺服器故障 `500`；沒有呼叫端的 callback |
| 同步或 async   | 同步、不做 I/O，只把一列加進 session                                                   |
| 失敗後誰負責   | `ClosingActionRunner` rollback；不重試                                                 |
| 生命週期與邊界 | 登錄表唯讀；紀錄活在 `run` 的交易裡                                                    |
| 下一個呼叫者   | 沒有；#1259 的裁定另外登錄自己的                                                       |

另外一個不在 `core`、但別的單會用的（樣本文字與單位狀態的介面已由 #773、#1279、#1327 寫過）：

| 項目           | `AnswerReader`                                                                                                                                    |
| :------------- | :------------------------------------------------------------------------------------------------------------------------------------------------ |
| 例外歸哪一類   | `open` 的 `404`、`403` 是使用者的拒絕；答案形狀不合、一次給超過 100 筆**樣本**、`AnswerPolicy` 自己丟的都是 `500`。一筆樣本有幾份不限，內部分批讀 |
| 同步或 async   | async，只讀                                                                                                                                       |
| 失敗後誰負責   | 呼叫端的 `read_snapshot` 會 rollback                                                                                                              |
| 生命週期與邊界 | `AnswerViewer` 只在同一個快照裡有效，不得保存或跨請求                                                                                             |
| 下一個呼叫者   | #1531 的歷程、#1260 的匯出                                                                                                                        |

## 權限檢查點

| 動作           | 第 2、3 步                                               | 第 4 步與之後                                                                                         |
| :------------- | :------------------------------------------------------- | :---------------------------------------------------------------------------------------------------- |
| 六個讀取       | `task.detail.view`：沒有生效角色 `404`；只有標記員 `403` | `AnswerReader.open` 在快照裡再確認角色；答案由 `ANSWER_POLICY` 決定先不顯示哪幾筆                     |
| 可以派給誰     | 同上                                                     | 不是專案負責人時是 `null`                                                                             |
| 重新指派、排除 | 同上                                                     | `TASK_LEADER_ONLY` `403`，先於讀 body；不看「編輯任務設定」那一格（題目 1）；`run` 鎖住之後再確認一次 |

沒有超出 PRD §權限矩陣「03 任務詳情」：專案負責人 `R/E`、審核員 `R`、標記員 `—`。

**標記員為什麼到不了答案**：八個端點在第 3 步就拒絕他，矩陣也打不開（標記員那一格在 PRD 上限外）。兼任專案負責人或審核員的人看得到別人已提交的答案，例外是自己還沒提交的那一筆（§自己還沒提交的那一筆）；標準答案與測試集標記則是任何人都沒有。

## 風險

| 風險                                                                                                                                 | 處理                                                                              |
| :----------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------- |
| 大任務在 SQLite 上讀得慢，而且擋住別人寫入                                                                                           | 加上新索引；照 §資料量 的上限與兩種大小量，超過就停下來回報；另有寫入等得到的測試 |
| 審核員清單的 `getReviewItem`（#1478，在 `main`）排隊沒有期限，瀏覽器 30 秒就放棄，整張清單變成載入失敗；本單和它共用名額，會更常遇到 | #1524 先修，擋住本單；它做的期限、忙碌的回答與 `ItemPlaces` 由本單接手            |
| 摘要與未指派清單是兩個請求，中間有人動作時，筆數可能差一次                                                                           | 兩邊用同一個狀態運算式；動作之後前端兩個一起重讀。每一個回應自己內部一定一致      |
| #1229、#1479 合併時改了名稱，或 #1483 先合併                                                                                         | 開工時逐項核對，見 §從別張單拿什麼、要不要等；不同就停下回報                      |
| 搬動 #1478 的讀作答程式時弄壞審核員清單                                                                                              | 只搬、不改；它的測試、計畫測試與量測的 `review-large` 都要照舊通過                |

## 規劃之間的出入

| #   | 出入                                                                             | 處理                                                             |
| :-- | :------------------------------------------------------------------------------- | :--------------------------------------------------------------- |
| C1  | 「尚無審核資料」要兩處共用                                                       | 已由 #1147 建成 `run_progress.review_data_exists`                |
| C2  | #1147 的 `ReviewCounts` 只有待審、爭議、例外；規格這一頁還要「待仲裁」的爭議項數 | 加必填的 `arbitration_items`                                     |
| C3  | #1147 的 `run` 不說有沒有觸發完成；`ui-design.md` 要知道任務狀態變了沒有         | commit 之後另讀一次任務狀態，不改 `run`                          |
| C4  | `public_values` 會回內容                                                         | 已由 #773、#1279 建好並有自己的測試；本單只當呼叫端              |
| C5  | 樣本編號                                                                         | 由 #1338 的 `list_summaries` 給，它已取代 `labels`               |
| C6  | 03-03 §資料欄位 說摘要只取輸入或背景；04-01 說取不到就退回 `id`                  | 兩張清單的退路不同，所以退路移到呼叫端，見 §樣本編號與摘要       |
| C7  | #1327 說 `unit_state` 收 `assignment_id`；本文原本寫收整個名額                   | 照 #1327                                                         |
| C8  | 規格 S245 要標記員與審核員分開排，#1370 只說「沒有值的排最後」                   | 用 #1370 的 `SortColumn.group`，分組的規則寫在 `result_order.py` |

### 從別張單拿什麼、要不要等

| 單                                                                                            | 本單拿什麼                                                                                                                                                                                          | 要不要等                                                                                             |
| :-------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------- |
| #1229 送出審核（已歸檔，PR #1510）                                                            | `hold_task`、`ReviewUnitRepository.lock_slot` 與 `lock`、改過的 `slot_counts`、真的送出的測試輔助、量測的 `--kept-plans`                                                                            | **要等**                                                                                             |
| #1479 審核員的摘要（規劃完成，#1229 之後做）                                                  | `state_counts` 收好幾次執行並扣掉被排除的、「沒有被排除」的那一段條件、`require_every_unit`                                                                                                         | **要等，而且不能同時做**：兩張都改 `repository/review_units.py`、`service/review_progress.py` 與量測 |
| #1524 審核員清單排隊沒有期限（#1479 之後做）                                                  | `ItemPlaces`、`ReaderLeftError`、`CLIENT_LEFT`、`TaskAnnotationAnswersBusyError`；前端的 `readWhenFree`、`LARGE_ANSWER_TIMEOUT_MS`、`BusyNote`、`UnreadNote`（字在 `common.json` 的 `largeAnswer`） | **要等**，擋住本單                                                                                   |
| #1350 仲裁                                                                                    | 待仲裁的件數                                                                                                                                                                                        | **要等**（經 #1259）：都改 `ReviewCounts` 與 `run_progress_reader.py`，本單以它的為底                |
| #1483 找下一筆（規劃完成）                                                                    | `open_position`、`assert_open_positions`                                                                                                                                                            | 沒有先後。後合併的維護，見 §名額的位置                                                               |
| #1517 最終例外池、#1259 負責人裁定與例外清單                                                  | `progress-tab.tsx`、`progress-empty.tsx`、看角色的 `visible-tabs.ts`；標記進度的兩塊                                                                                                                | **要等**，擋住本單                                                                                   |
| #1531 審核歷程                                                                                | 沒有                                                                                                                                                                                                | 在本單之後                                                                                           |
| #1478 審核員清單                                                                              | `answer_statistics.py`、`answer_names.py`、分批讀作答的程式、`review_viewers.py`、`answer_excerpt.py` 的 `AnsweredForm`                                                                             | 已合併                                                                                               |
| #1228 審核一個單位、#1319 鎖住作答、#1406 一位標記員                                          | `own_open_slots`；上鎖順序的那張表；—                                                                                                                                                               | 已合併                                                                                               |
| #1327、#1338、#1369、#1370、#1414、#1419、#1147、#1199、#1200、#774、#773、#1279、#778、#1317 | 審核單位與狀態、備妥的文字、篩選與排序的元件、排序的規則、分頁開放的清單、真的 IAA、收尾動作、名額狀態、作答的形狀、真的送出                                                                        | 已合併                                                                                               |

順序：契約 → 後端全部 → 前端全部，同時只有一位開發者。

## 技術待決問題

六題都由主 session 於 2026-12-23 依維護者 2026-12-22 的授權定案，維護者可覆核。

| #   | 問題                           | 決定                                                                                                                                                          |
| :-- | :----------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| O1  | 作答的 `value` 有哪些鍵        | 由本單定，給所有寫入者共用；使用者取的名字不得當鍵；序列標註也存文字；位置以碼位計。見 §作答的形狀                                                            |
| O2  | 「樣本 ID」顯示什麼（C5）      | 照規格 04-01，以整個資料集版本決定：每一個檔案的 `id` 都可公開、用途不是輸出，而且每一筆都有值，才用 `id`，否則每一筆都是清單裡的位置；最多 200 個碼位加「…」 |
| O3  | 摘要取不到文字時（C6）         | 留空，不退回 `id` 或列號                                                                                                                                      |
| O4  | 一筆樣本的名額全部被排除       | 結果表不列。結果表的筆數會比總樣本數少，差的就是這些                                                                                                          |
| O5  | 排除原因的字數上限             | 500 字，和退回原因相同，以碼位計                                                                                                                              |
| O6  | 兩位負責人把同一筆派給同一個人 | 兩邊都成功，只寫一次                                                                                                                                          |

2026-12-24 補進規劃時新出現的，由主 session 決定：

| #   | 問題                                                                  | 建議                                                                                                                    |
| :-- | :-------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------- |
| O7  | 依 `id` 排序要有存好的排序用字串，放哪裡                              | 加在 #1338 的 `task_item_search_text`，現在已合併。另建一張表可以不等，但發布前的備妥、既有資料的補齊與清理都要再做一套 |
| O8  | S394 到 S399 在 `scenario-ledger.json` 指向本單，卡片的 45 條卻沒有列 | 收進本單：答案先不顯示的規則本來就在這裡做，拿掉就沒有人驗。條數變成 51，仍在 75 以下；卡片與驗收條件跟著改             |
| O9  | 預設依完成時間排，使每次打開都要彙總全部名額                          | 先照規格做、最先量；SQLite 超過 10 秒才談存一份完成時間                                                                 |
