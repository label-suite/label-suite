# System Design

本文件是 change `task-progress-results`（issue #1258）的後端設計，接在 #1147（change `task-lifecycle`）與 #1199（change `dataset-import`）後面。用詞沿用 `system-analysis.md`；「名額」是一份標記作業，也就是 `task_annotation_assignment` 的一列。欄位與錯誤碼的全文在 `api-contract.md`。

## 決定

| #   | 決定                                                                                                                            | 沒有選的做法與代價                                                                                                                            |
| :-- | :------------------------------------------------------------------------------------------------------------------------------ | :-------------------------------------------------------------------------------------------------------------------------------------------- |
| P1  | 答案只有一個出口 `AnswerReader`。它先問 `ANSWER_POLICY` 這一頁哪幾筆樣本先不給看，才去讀 `answer_payload`；其他查詢都不選這一欄 | 每個查詢自己加條件：規則一變，要改清單、細項、統計三處，漏一處就外洩。代價是每一頁多一句 SQL                                                  |
| P2  | 重新指派與排除都經過 #1147 的 `ClosingActionRunner`                                                                             | 重新指派自己鎖、自己檢查：少數一次名額，但同樣的鎖與狀態檢查會有兩份。重新指派不可能讓回合完成，這次檢查是白做的                              |
| P3  | 不用重送鍵。同樣的請求再送一次，靠名額現在的樣子認出來，回原結果                                                                | 加 `Idempotency-Key`：要多一張表或多一欄。代價是兩位負責人選了**同一個人**時，兩邊都會看到成功；只寫一次、只有一筆稽核                        |
| P4  | 退回自誰與原因存成名額的兩欄，只留最後一次                                                                                      | 另開一張退回紀錄表：留得住每一次，但一次退回幾萬筆就要多寫幾萬列，而規格只要目前未指派的那一次。代價是更早的退回查不到                        |
| P5  | 審核單位的狀態加在 #1147 的 `REVIEW_PROGRESS` 同一個物件上：它原本給個數，現在也給「這一個單位是什麼狀態」                      | 另開一個接點：#1229 可能只接一邊，合計說有爭議、結果表仍寫「待審」。放在同一個 Protocol，少做一個 `mypy` 就不過                               |
| P6  | 每個端點的讀取都在一個 `read_snapshot` 裡；摘要與成員進度表是同一個回應                                                         | 拆成兩個端點：各自較小，但兩次讀之間有人提交，加總就對不上                                                                                    |
| P7  | 樣本的文字在 Python 挑欄位，一次最多 100 筆，經 `dataset` service 的新函式                                                      | 在 SQL 用 JSON 運算子只取要的欄位：PostgreSQL 16 上只要那一筆的**任何一欄**含 `U+0000`，`->` 與 `->>` 都會失敗（實測），而 #1199 允許這種內容 |
| P8  | 八種輸出類型在 `output_types.json` 各登錄一種呈現方式，共五種；程式只認呈現方式                                                 | 依輸出類型的名稱分支：新增一種就要改程式，違反 Hard Rule 5                                                                                    |
| P9  | 不存統計或進度的快取，每次重算                                                                                                  | 存一份累計：讀取快，但每個寫入點都要維護，漏一個就永遠不準。代價是大任務讀得慢，見 §資料量                                                    |
| P10 | 一份清單用不用 `id`，每個資料集版本只看一次全部紀錄，答案記在行程裡；見 §樣本編號與摘要                                         | 每次請求都查，或匯入時就算好存欄位。代價是行程重啟後的第一次讀取多 1 到 4 秒                                                                  |

## 分層與類別

除了標明的一處，都在 `backend/app/modules/task/`。

| 層         | 檔案                                                                                         | 狀態 | 做什麼                                                                                                                                               |
| :--------- | :------------------------------------------------------------------------------------------- | :--- | :--------------------------------------------------------------------------------------------------------------------------------------------------- |
| 設定       | `output_types.json`、`output_types.py`                                                       | 修改 | 每種輸出類型加 `presentation` 與 `answer_rules`；沒有寫或不認得時服務起不來                                                                          |
| 純函式     | `answer_values.py`                                                                           | 新增 | 五種形狀的檢查與讀法，見 §作答的形狀；#774 先做時由它建                                                                                              |
| 純函式     | `answer_statistics.py`                                                                       | 新增 | 一筆樣本的分布、每個維度的平均與上下界、每一個分數在界內或界外                                                                                       |
| 純函式     | `item_summary.py`                                                                            | 新增 | `RunItem`、樣本編號 `sample_label` 與文字摘要（規格 04-01 §文本摘要怎麼來），#773、#775、#778 共用                                                   |
| 純函式     | `run_progress.py`（#1147）                                                                   | 修改 | `RunProgress`、`ReviewCounts` 加 `arbitration_items`；`RunProgress` 另加 `excluded`                                                                  |
| Service    | `service/answer_access.py`                                                                   | 新增 | `AnswerViewer`、`AnswerPolicy`、`AnswerReader`、接點 `ANSWER_POLICY`                                                                                 |
| Service    | `service/own_submission_first.py`                                                            | 新增 | `OwnSubmissionFirst`，和它自己的那一句 SQL 放在 `repository/own_submissions.py`；見 §自己還沒提交的那一筆                                            |
| Service    | `service/stage_runs.py`                                                                      | 新增 | 目前這一輪有哪些階段、選的是哪一個、各自的結果，與這一輪凍結的設定（`config`）                                                                       |
| Service    | `service/annotation_progress.py`                                                             | 新增 | 摘要與成員進度表                                                                                                                                     |
| Service    | `service/annotation_slots.py`                                                                | 新增 | 未指派清單、成員標記細項                                                                                                                             |
| Service    | `service/annotation_results.py`                                                              | 新增 | 標記結果表與篩選的選項                                                                                                                               |
| Service    | `service/slot_actions.py`                                                                    | 新增 | 重新指派、排除                                                                                                                                       |
| Service    | `service/item_texts.py`                                                                      | 新增 | 一頁樣本的編號與摘要，未指派清單只要編號；唯一呼叫 `dataset` 新函式的地方                                                                            |
| Service    | `service/run_progress_reader.py`（#1147）                                                    | 修改 | `ReviewProgressReader` 加 `unit_state`；`RunProgressReader.read` 帶出 `excluded`                                                                     |
| Service    | `service/annotation_work.py`                                                                 | 修改 | 退回時把 `lapse.kind` 一起交給 repository                                                                                                            |
| Repository | `repository/slot_states.py`                                                                  | 新增 | 名額狀態的 SQL 運算式，五個值照規格的順序                                                                                                            |
| Repository | `repository/run_progress.py`（#1147）                                                        | 修改 | `slot_counts` 改用上一列的運算式；`SlotCounts` 加 `excluded`                                                                                         |
| Repository | `repository/annotation_progress.py`、`repository/annotation_results.py`                      | 新增 | 每位成員的合計、未指派清單、一位成員的提交；結果表的樣本與子列。都不選 `answer_payload`                                                              |
| Repository | `repository/annotation_answers.py`                                                           | 新增 | 依識別碼讀已提交的答案，每 100 份一批                                                                                                                |
| Repository | `repository/own_submissions.py`                                                              | 新增 | 這一頁的樣本裡，看的人自己還有沒提交名額的是哪幾筆                                                                                                   |
| Repository | `repository/slot_writes.py`                                                                  | 新增 | 鎖一個名額、改受派者、寫排除紀錄；寫入的方法第一個參數都是 `LockedRun`                                                                               |
| Repository | `repository/annotation_work.py`                                                              | 修改 | `release_unsubmitted` 多寫兩欄                                                                                                                       |
| Model      | `models/assignments.py`                                                                      | 修改 | 兩欄                                                                                                                                                 |
| Router     | `router/annotation_progress.py`、`router/annotation_results.py`、`router/slot_actions.py`    | 新增 | 六個端點                                                                                                                                             |
| Schemas    | `schemas/annotation_progress.py`、`schemas/annotation_results.py`、`schemas/slot_actions.py` | 新增 | 明列欄位，見 `api-contract.md`                                                                                                                       |
| `dataset`  | `service/public_values.py`、`repository/public_items.py`                                     | 新增 | `public_values(db, item_ids, columns)`：只讀 `dataset_item`，只回點名的欄位                                                                          |
| `dataset`  | `service/public_columns.py`、`repository/public_columns.py`                                  | 新增 | `is_public_in_every_record(db, version_id, column)`：這一欄在每個檔案都可公開，而且每一筆都有值。只回一個布林，定版的版本記住答案                    |
| core       | `core/audit_registry.py`                                                                     | 修改 | 兩個稽核動作                                                                                                                                         |
| 入口       | `frontend/nginx.conf`                                                                        | 修改 | 三個 `POST` 路徑放寬到 3 MiB，見 §重新指派與排除                                                                                                     |
| 沿用       | `ClosingActionRunner`、`RunProgressReader`、`round_agreement`、`REVIEW_PROGRESS`（#1147）    | —    | 鎖與完成檢查、五種數字、回合結果、審核的接點                                                                                                         |
| 沿用       | `TrialRoundRepository`、`member_directory`、`TaskRoleReader`、`TASK_LEADER_ONLY`             | 不改 | 目前這一輪、姓名、角色、第 4 步條件                                                                                                                  |
| 沿用 core  | `require_permission`、`read_snapshot`、`AuditRecorder`、`Clock`                              | 不改 | 搜過 `app/core/` 與 `app/modules/task/`：沒有「誰看得到答案」的判定，也沒有輸出類型的呈現方式可以沿用；`current_record` 只給標記員讀自己的，不拿來用 |

`ignore_imports` 加一條：`app.modules.task.service.item_texts -> app.modules.dataset.service`。姓名走既有的 `member_directory`。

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
    +list(grant AccessGrant, filters ResultFilters, limit int, offset int) TaskAnnotationResultsData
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
    <<service>>
    +labels(config StoredSettings, version_id UUID, items Sequence~RunItem~) Mapping~UUID, str~
    +read(config StoredSettings, version_id UUID, items Sequence~RunItem~, locale str) Mapping~UUID, ItemText~
  }
  class RunItem {
    <<frozen dataclass>>
    +item_id UUID
    +position int
  }
  class AnswerReader {
    <<service>>
    +open(grant AccessGrant) AnswerViewer
    +read(viewer AnswerViewer, config StoredSettings, units Sequence~AnswerUnit~) AnswerBatch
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
    +unassigned(task_id UUID, run_id UUID, limit int, offset int) SlotPage
    +holders(run_id UUID, item_ids Collection~UUID~) Mapping~UUID, frozenset~UUID~~
    +submitted_by(task_id UUID, run_id UUID, membership_id UUID, unit_state ColumnElement, limit int, offset int) SlotPage
  }
  class AnnotationResultsRepository {
    <<repository>>
    +any_submitted(run_ids Sequence~UUID~) bool
    +items(run_ids Sequence~UUID~, filters ResultFilters, unit_state ColumnElement, limit int, offset int) ItemPage
    +slots(run_ids Sequence~UUID~, item_ids Collection~UUID~, unit_state ColumnElement) list~ResultSlotRow~
  }
  class AnnotationAnswerRepository {
    <<repository>>
    +submitted(task_id UUID, assignment_ids Collection~UUID~) Mapping~UUID, dict~
  }
  class SlotWriteRepository {
    <<repository>>
    +run_of(task_id UUID, assignment_id UUID) UUID | None
    +lock_slot(locked LockedRun, assignment_id UUID) SlotRow | None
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
  AnswerReader --> AnnotationAnswerRepository
  RunProgressReader --> ReviewProgressReader
  AnnotationAnswerRepository --> AnnotationRecord
  AnnotationProgressRepository --> TaskAnnotationAssignment
  AnnotationResultsRepository --> TaskAnnotationAssignment
  SlotWriteRepository --> TaskAnnotationAssignment
  SlotWriteRepository --> TaskAnnotationExclusion
```

## 端點

六個端點都掛 `task.detail.view`，tag 是 `task`，路徑前綴 `/api/v1/tasks/{taskId}`。

| operationId                        | 路徑                                          | 給誰                                          |
| :--------------------------------- | :-------------------------------------------- | :-------------------------------------------- |
| `getTaskAnnotationProgress`        | `GET /task-annotation-progress`               | 專案負責人、審核員                            |
| `listTaskUnassignedAnnotations`    | `GET /task-unassigned-annotations`            | 同上；可以派給誰只給專案負責人                |
| `listTaskMemberAnnotations`        | `GET /task-member-annotations/{membershipId}` | 同上                                          |
| `listTaskAnnotationResults`        | `GET /task-annotation-results`                | 同上                                          |
| `createTaskAnnotationReassignment` | `POST /task-annotation-reassignments`         | 專案負責人（`TASK_LEADER_ONLY`，先於讀 body） |
| `createTaskAnnotationExclusion`    | `POST /task-annotation-exclusions`            | 同上                                          |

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
    withheld: frozenset[SampleKey]
```

1. `open(grant)` 在 `read_snapshot` 裡再讀一次這個人生效的角色，和授權時檢查過的角色取交集。授權之後、讀取之前被停用的人在這裡得到 `404`；只剩標記員的人得到 `403`。沒有專案負責人或審核員身分就拿不到 `AnswerViewer`，沒有它就讀不了答案。`open` 也排在讀階段與名單之前，所以被拒絕的人什麼都拿不到
2. 清單的查詢只給狀態與識別碼。`read` 把這一頁的樣本交給 `ANSWER_POLICY.withheld`，扣掉回來的那幾筆，才去讀其餘的內容。先不給看的內容不會離開資料庫
3. `read` 收這一輪凍結的設定 `config`，由它取出輸出類型的呈現方式，並以 `answer_values.py` 的 `dimension_names(config)` 取出 `expected_dimensions`，交給檢查函式；`AnswerReader` 自己不查設定。設定由 `StageRunReader` 在同一個快照裡讀出來，放在 `StageRuns.config`；`TaskAnnotationResultsService.list` 與 `TaskAnnotationSlotService.member` 都把它交給 `AnswerReader.read` 與 `ItemTextReader.read`。設定凍結在一輪，所以標記結果一頁裡有好幾次執行時也只有一份
4. 統計與上下界只從 `read` 的結果算。先不給看的樣本，統計也是 `null`，因為平均值說得出別人的答案
5. 回應每筆樣本有 `answersWithheld`，所以「先不顯示」和「還沒有人提交」分得開

### 自己還沒提交的那一筆

比 03-03 的角色聯集嚴，**等維護者確認**（clarification Q1）。

**規則**：同一次執行裡，看的人自己還有這一筆樣本的名額沒提交，這一筆的答案與統計就先不顯示；標記結果與成員標記細項都照這一條。他提交之後，下一次讀取就看得到。其他樣本、狀態、提交時間、審核狀態、摘要與標記進度的數字都照常。

`OwnSubmissionFirst` 用一句 SQL 回答整頁：這一頁的樣本裡，有名額的受派者是這個帳號（比 `user_id`，不比成員資格）、沒有排除、也沒有已提交紀錄的，是哪幾筆。走名額的唯一鍵 `(task_run_id, dataset_item_id, slot_no)`，一頁最多 100 筆樣本。

| 情況                                     | 看不看得到                             |
| :--------------------------------------- | :------------------------------------- |
| 自己的名額還沒開始，或只有草稿           | 先不顯示                               |
| 自己已提交                               | 看得到                                 |
| 自己的名額被退回（停用或移除標記員身分） | 看得到：已經不是他的了                 |
| 那個名額已被排除                         | 看得到                                 |
| 自己的名額在別次執行（含舊的一輪）       | 看得到；一筆樣本在同一輪只屬於一次執行 |
| 這一筆樣本沒有他的名額                   | 看得到                                 |
| 自己有兩列標記員資格，一列提交、一列沒有 | 先不顯示                               |

每一列在標記結果與成員標記細項各一個整合測試，以帶記號的答案搜整個回應：先不顯示時，記號與統計的數字都找不到，`answersWithheld` 是 `true`。

**擋不住的**：專案負責人可以停用自己的標記員身分，名額退回之後就看得到。每一次異動都有紀錄，不另外擋。

**拿掉的方法**：維護者選擇照聯集時，刪 `own_submission_first.py`、`own_submissions.py` 與它們的測試，`ANSWER_POLICY` 改成一個一律回空集合的實作，契約拿掉 `answersWithheld`，畫面拿掉那一句話。查詢、分頁與其他端點都不必改。

### 什麼一定不會出現

| 內容                                         | 怎麼成立                                                                                                                                                                                                                                                       | 怎麼測                                                                                 |
| :------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------- |
| 只有標記員、非成員、已停用的人的任何資料     | 第 3 步 `403`、`404`，先於任何查詢；`open` 再確認一次                                                                                                                                                                                                          | S10 的八種身分打六個端點，另加「授權之後才被停用」；`403` 的內容在有沒有提交時完全相同 |
| 別人的草稿                                   | 內容的查詢固定 `status = 'submitted'`，草稿不會離開資料庫；統計、摘要、細項的筆數都不含它。結果表只寫那一份是「草稿」                                                                                                                                          | 草稿放記號字串，掃六個端點的回應與 log                                                 |
| 已作廢的草稿                                 | 每個查詢都是 `status <> 'abandoned'`；未指派清單只給來源成員與原因                                                                                                                                                                                             | 停用有草稿的人，掃全部回應                                                             |
| 標準答案、切分、測試集標記、受保護的值與欄名 | `public_values` 只碰 `dataset_item`；`task` 只點名用途是輸入、背景的欄位與 `id`。`is_public_in_every_record` 讀分類，每個檔案都可公開才看 `dataset_item` 的那一欄；只回一個布林，不說是哪個檔案、哪一筆、哪一類，也不寫進 log。#1199 的匯入契約與 SQL 監聽不變 | 沿用 #1199 的假答案與假欄名，加上這六個端點                                            |
| 缺答案的筆數與行序                           | 樣本編號不得用來源檔的行序，見下方                                                                                                                                                                                                                             | 回應裡沒有 `source_row_no`                                                             |
| 「無法判定」的理由、備註、作答時間、Email    | 回應明列欄位，沒有這幾個                                                                                                                                                                                                                                       | 單元測試鎖住 schema 的欄位名稱                                                         |
| 誰開始審了                                   | `unit_state` 只看已送出的審核                                                                                                                                                                                                                                  | #1229 的契約測試                                                                       |

`tests/lint/test_answer_payload_readers.py`（標 `lint`）以 `ast` 掃 `app/`，每一條附一個會失敗的反例：

- `answer_payload` 只能出現在 `models/`、`repository/annotation_work.py` 與 `repository/annotation_answers.py`
- **整列讀取作答紀錄**在 `app/` 任何地方都不准：`select(AnnotationRecord)`、`select(…, AnnotationRecord)`、`session.get(AnnotationRecord, …)`、`AnnotationRecord.__table__`，含換過名字的 import 與 `aliased`。這種寫法帶得出答案卻沒有出現欄位名。現在的程式沒有一處這樣寫
- `AnswerViewer(` 只能出現在 `service/answer_access.py`

#779 寫入時要把自己的檔案加進名單，那就是審查的時機。

標記員用的清單與工作區**不得**呼叫這六個端點或 `AnswerReader`：#775 到 #779 有自己的回應。

## 讀取

### 數字

- **名額的狀態**只有一份運算式：已排除 → 已提交 → 未指派 → 草稿中 → 已指派待處理。#1147 的合計、成員進度表、清單與結果表都用它
- **五種數字**由 #1147 的 `RunProgressReader` 讀。總樣本數是 `task_run.item_count`（題目 2）；分母是全部減已排除
- **已排除的個數**出自同一句 `GROUP BY`：它本來就把已排除分成一組，只是沒有帶出來。`SlotCounts` 與 `RunProgress` 各加必填的 `excluded`，不另外查。`assignmentCount` 是未指派、未提交、已提交三個相加；整合測試在每一種準備資料上斷言 `assignmentCount + excludedCount` 等於那個階段的名額總數。完成檢查與 `review_data_exists` 不看 `excluded`
- **成員進度表**是一句 `GROUP BY` 受派者，和合計同一個快照。啟用中的標記員都列，沒有名額的是 0；已停用或已移除的，已提交大於 0 才列；審核員列、數字是 `null`。各列已完成數的和一定等於合計的已提交，整合測試在每一種準備資料上核對
- 一列是一列成員資格。移除後又加回來的人會有兩列，各算各的
- **排序**由 `sort` 決定，在 service 排，因為整張表本來就全部回傳：沒有數字的排最後，同分依姓名、再依識別碼。速度全部是 `null` 時，順序就是同分的規則
- **品質旗標**：已完成不到 10 筆是資料不足，其餘 `null`（決定 7）
- **尚無審核資料**：`review_data_exists(progress)` 是 `submitted > 0 or unassigned + unsubmitted == 0`，由 #1147 放在 `run_progress.py`，概覽與這裡都呼叫它。是否時，審核四項都是 `null`
- **回合的結果**沿用 #1147 概覽的 `iaaStatus` 與 `round_agreement`，回應用同一個 schema

### 清單

| 清單         | 內容與排序                                                                             | 分頁                      |
| :----------- | :------------------------------------------------------------------------------------- | :------------------------ |
| 未指派       | 選中階段裡狀態是未指派的名額；依 `list_position`、`slot_no`                            | `limit` 預設 20、上限 100 |
| 成員標記細項 | 那一列成員資格在選中階段**已提交**的名額；依提交時間由新到舊，再依名額識別碼。草稿不列 | 同上                      |
| 標記結果     | 這一輪全部執行的樣本；試標依回合、正式標記排最後，再依 `list_position`                 | 同上                      |

- 一筆樣本的名額**全部被排除**時，結果表不列它（見 O4）
- 完成狀態：沒有排除的名額全部已提交是 `submitted`；有草稿，或交了一部分，是 `draft`；其他是 `pending`
- **篩選的對象是樣本**：五個條件都在 SQL，條件之間是「而且」。標記員與審核狀態是「任一份符合」；留下的樣本展開後仍列出全部子列
- 頁裡的樣本用一句查出子列，再一句讀答案，再讀一次文字。句數固定（編號的判斷只有行程第一次遇到那個版本時多兩句），和筆數、回合數無關，測試鎖住
- 細項指名的人不是這個任務的標記員時，回空的清單、成員是 `null`，不回 `404`，理由同 §端點 的階段
- 「這一輪一筆都沒提交」是單獨的布林值，不從篩選後的筆數推
- 標記員的選項和成員進度表同一條規則，範圍是這一輪全部執行。審核員的選項是空的，由 #1259 補

### 樣本編號與摘要

`item_summary.py` 照規格 04-01 §文本摘要怎麼來 第 26–29、34 條，讀**凍結在這一輪**的設定版本。用途是輸出的欄位不會被點名，所以連讀都不會讀。

- **樣本編號**：整個資料集版本只決定一次，**同一張清單不混用兩種編號**。看起來不一樣的那幾列，會說出它們來自哪一個檔案

  | 條件                                                                                       | 整張清單顯示                              |
  | :----------------------------------------------------------------------------------------- | :---------------------------------------- |
  | 這個版本**每一個檔案**的 `id` 都列為可公開、用途不是輸出，而且**每一筆紀錄**都有不是空的值 | 資料的 `id`，最多 200 個碼位，超過加「…」 |
  | 有任何一個檔案或一筆紀錄不符合                                                             | 每一筆在清單裡的位置（04-01 第 31 條）    |
  - 版本取自這一輪凍結的那一個，由 `StageRunReader` 帶出來
  - `ItemTextReader` 收的一筆是 `RunItem`：放在 `item_summary.py` 的 frozen dataclass，只有 `item_id: UUID`（`dataset_item.id`）與 `position: int`（在這次執行的清單裡排第幾筆，從 1 起算，即 `task_run_item.list_position`）
  - 回應不說用的是哪一種、也不說原因。`dataset_item.id` 只當鍵
  - 規則只有一個函式：`item_summary.py` 的 `sample_label`，由 `ItemTextReader.labels` 與 `read` 呼叫。#773 的標記清單用 `labels`，不另寫
  - **由本單建**；順序改成 #773 先做時，由它照同樣的路徑與簽章建，本單沿用

- **怎麼判斷**：`dataset` 的 `is_public_in_every_record(db, version_id, column) -> bool`。先讀各檔案的分類，有一個不是可公開就回否，不看紀錄；都是才找「有沒有一筆沒有值」，找到第一筆就停

  | 情況                                                        | 算不算有值                           |
  | :---------------------------------------------------------- | :----------------------------------- |
  | 字串，去掉前後的空白（半形、全形空格、Tab、換行）之後還有字 | 有                                   |
  | 數字（含 0）、布林                                          | 有，顯示它的字串值（04-01 第 27 條） |
  | 空字串、只有空白、`null`、沒有這個鍵                        | 沒有                                 |
  | 陣列、物件                                                  | 沒有：當不了編號                     |
  | 有紀錄的檔案沒有這一欄                                      | 分類裡就沒有它，整個版本回否         |
  | 零筆的檔案                                                  | 不列入判斷；全部檔案都零筆時回否     |
  - PostgreSQL 的 `->` 遇到同一筆任何地方有 `U+0000` 或單獨的代理字元都會失敗（實測）。所以文字裡有 `\u` 時，先把這兩種跳脫以 `regexp_replace` 換成一個普通字元再轉回 `json` 取值；只用來判斷空不空，不影響結果，換掉的內容也不離開資料庫。SQLite 的 `json_type` 與 `json_extract` 沒有這個問題
  - `sample_label` 顯示時用同一套「有沒有值」的規則。版本回是而那一筆沒有值時是程式錯誤，丟例外，不自己換成位置

- **答案怎麼留**：

  | 做法                           | 好處                                   | 代價                                                                                                                      | 結果   |
  | :----------------------------- | :------------------------------------- | :------------------------------------------------------------------------------------------------------------------------ | :----- |
  | 每次請求都查                   | 沒有狀態                               | 正常的資料每一筆都有值，所以「提早停」停不下來，每次都看完全部。三個清單每翻一頁多 1 到 4 秒，SQLite 上別人的寫入也跟著等 | 不採用 |
  | **同一句，每個版本記在行程裡** | 每個行程、每個版本只查一次；不改資料表 | 重啟後或換一個行程，第一個讀的人要等那一次                                                                                | 採用   |
  | 匯入時算好存一欄               | 讀取沒有代價                           | 多一欄，要改 #1199 的匯入、定版與改分類                                                                                   | 不採用 |
  - 記的東西：`(version_id, column)` 對一個布林，最多 1,024 個，滿了丟掉最久沒用的。只記**已定版**的版本；草稿照算、不記。查詢失敗不記。兩個請求同時第一次問時各查一次，答案相同，不加鎖
  - **和 ADR-003 D8 不衝突**：那裡不採用行程內快取，是因為排行榜會變，各行程的副本可能不一致。定版的版本不會變（觸發器擋下修改），識別碼不重用，每個行程算出來的必然相同，沒有「過期」這件事；丟掉只多花一次時間
  - 量過（20 萬筆、約 400 MB，主機忙碌，只能看量級）：PostgreSQL 16 約 1.5 到 1.8 秒，每一筆都要替換跳脫時 3.9 秒；SQLite 每筆 300 位元組 0.2 秒、每筆 5 KB（共 1 GB，超過匯入上限）1 到 5 秒
  - §資料量 的上限也適用第一次：量測要分「行程剛啟動」與「已經記住」兩種。超過就停下來回報，那時再考慮存欄位

- **摘要**：取不到文字就是 `null`，不退回 `id` 或列號（見 O3）。**兩個端點把它截到 1,000 個碼位，後面加「…」**；`item_summary.py` 的共用規則不截（04-01 第 38 條），截斷在這兩個端點組回應時做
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

- 維度的名稱、個數與順序取自設定，不出現 valence、arousal。比上下界時容許 `1e-9` 的誤差，免得大家分數相同時被判成超出
- 勾了「無法判定」的不計入平均與標準差，另外給一個次數
- 分布依次數由多到少，同次數依設定的順序、再依文字
- 統計只給數字，文字由前端組：03-03 與 04-01 的寫法不同，算法相同
- 關係字串中間那一段用關係類型，沒有類型時用關係觸發詞的文字
- 存著的答案不符合形狀時，丟例外、回 `500`，log 只有名額識別碼。#779 會在寫入時驗證，讀到不合的就是資料壞了，不得當成沒有作答
- 測試用平台名單沒有的 `probe_output` 登錄成每一種呈現方式各跑一次

形狀與單位見 §作答的形狀。

## 作答的形狀

#774 的快照、#778 與 #779 的寫入、#781 的比對、#784 與 #785 的統計都讀同一份答案，所以形狀在這裡定，**定義的本體在字典**（`annotation_record` §`answer_payload` 的結構），本文不重抄鍵名。

| 項目     | 位置                                                      | 做什麼                                                                                                                                                            |
| :------- | :-------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 模組     | `backend/app/modules/task/answer_values.py`               | 五種形狀各一個檢查函式與讀出的型別，讀與寫共用。查形狀：鍵、型別、位置成對、`start < end`、合併鍵不重複；給了預期的維度名稱時，也查維度齊不齊。純函式，不讀資料庫 |
| 案例     | `backend/tests/contracts/answer_value_cases.json`         | 每一例有輸出類型的形狀、整筆作答、四個參數、預期通過或錯誤代碼；另一組是兩筆算不算同一筆；第三組是文字、碼位位置與對應的 UTF-16 位置                              |
| 後端測試 | `backend/tests/unit/task/test_answer_values.py`           | 讀上面那一份，全部跑                                                                                                                                              |
| 前端     | `frontend/src/lib/text-offsets.ts` 與它的測試、作答的檢查 | **由 #778 建**，測試讀同一份案例。本單的前端只畫後端整理好的答案，不碰原始形狀與位置                                                                              |

- **這個模組由 #1258 與 #774 先實作的那一張建，路徑與案例檔就是上表**；後到的只補自己要的案例。**先做的那一張也一起帶字典的那一節**，免得程式比定義早到。#774 的快照檢查沿用它，自己的受保護鍵名檢查仍照跑：字典的固定鍵名和那份名單沒有重疊，已逐一對過
- 每種輸出類型的差別寫在 `output_types.json`：`presentation` 是形狀，`answer_rules` 是「最多幾條路徑」「位置是不是必填」「能不能相交看哪一個設定」。檢查函式只收這些值，不看輸出類型的名稱
- **形狀到處都一樣，寬嚴看誰寫入**，由寫入的那個動作決定，本體在字典「看誰寫入」。檢查函式收兩個分開的參數，都沒有預設值，和 #774 的 §快照用哪一種寬嚴 是同一組：

  | 參數                                                       | 標記員提交，與它的快照 | 草稿、仲裁定案、例外收尾，與其他動作的快照 |
  | :--------------------------------------------------------- | :--------------------- | :----------------------------------------- |
  | `bypass_reason_required`：勾了「無法判定」，理由是不是必填 | `True`                 | `False`                                    |
  | `empty_lists_allowed`：清單可不可以是空的                  | `False`                | `True`                                     |

  維護者之後若放寬「提交至少一筆」，只改提交時傳的 `empty_lists_allowed`，形狀、存著的資料與其他呼叫端都不動

- 草稿另外准許還沒作答（`value` 是 `null` 而沒勾「無法判定」）、缺維度與空的自由文字，這是第三個參數 `draft`；定案與快照不准
- **第四個參數 `expected_dimensions`**：評分型應該有哪些維度，型別是 `Mapping[str, tuple[str, ...]] | None`，鍵是 `outputs[].kind`。由呼叫端從那一輪凍結的設定取，檢查函式自己不讀設定。取名稱的是同一個模組的純函式 `dimension_names(config)`：只看 `output_settings.json` 宣告的 `dimension`、`dimension_list` 欄位，不看輸出類型的名稱（Hard Rule 5）。`AnswerReader.read` 與 #774 的 `record_history` 都用它，由先實作的那一張建。沒有預設值；`None` 就是「不給」

  | 檢查的是                                                                         | 給什麼         | 結果                                              |
  | :------------------------------------------------------------------------------- | :------------- | :------------------------------------------------ |
  | 標記員提交、整份的定案、每一種動作的快照（一律是完整的作答）、本單讀已提交的答案 | 設定的維度名稱 | 恰好是這些名稱；缺一個或多一個都拒絕              |
  | 草稿                                                                             | 設定的維度名稱 | 缺的不放那一筆，不寫 `null`；多出設定沒有的仍拒絕 |
  | 只有一個爭議項的定案值                                                           | `None`         | 只有那一個維度，只查形狀                          |

  只比名稱，不比順序：顯示與統計都照設定的順序。`scores` 不論誰寫入都至少一筆；一個維度都還沒填的草稿是還沒作答，`value` 是 `null`。給了名稱卻漏掉某個評分輸出，是呼叫端的程式錯誤

- 本單讀已提交的答案時，前兩個參數用寬的那一組：不重判當初該不該收，規則改了舊資料照樣讀得出來。維度照給，由 `AnswerReader.read` 從收到的 `config` 取：設定和答案凍結在同一輪，缺維度就是資料壞了
- 維度以外，要看設定或原文才查得到的由 #779 做：標籤在不在設定裡、分數範圍、選取數上限、位置有沒有超出原文、`text` 等不等於那一段、能不能相交
- 案例一定要含：維度叫 `split`、標籤叫 `gold`（都要通過）；表情符號前後的位置；同樣文字在兩則發言；項目對的兩段同起訖；只有關係觸發詞沒有位置；多一個鍵、`null` 位置、`end` 等於 `start`（都要拒絕）；「無法判定而理由是空字串」與「清單是空的」各兩次，提交時拒絕、定案時通過；兩個維度只有一個，草稿通過、提交拒絕、不給維度名稱時通過；維度的值寫成 `null`、多出設定沒有的維度（都要拒絕）

### 位置的單位：Unicode 碼位

| 選項                       | 好處                                                                                                                               | 代價                                                                            |
| :------------------------- | :--------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------ |
| **碼位（採用）**           | 研究資料與 Python 這樣算；平台既有的字數上限（自由文字、標記說明、名稱）前後端都已經這樣算；一個表情符號只算 1，後面的標記不會位移 | 瀏覽器的選取與字串是 UTF-16，要換算；忘了換算時，沒有表情符號的測試資料看不出來 |
| UTF-16 單位                | 前端不必換算，已交付的預覽不用改                                                                                                   | 匯出給 Python 用會錯位；後端每次切文字都要換算；瀏覽器的實作細節變成資料格式    |
| 使用者看到的一個字（字素） | 最直覺                                                                                                                             | 切法隨 Unicode 版本與瀏覽器改變，同一份資料可能對不起來                         |

**現在的程式算的是 UTF-16，而且都還沒存進資料庫**，所以改得起：

| 地方                                                                                                                                                                 | 現在                                                                                             | 要不要改                                                                                                                                                      |
| :------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 新增任務的預標記（#761、#1098）：`dataset/prefill-shapes.ts` 寫明「JavaScript string index」，`prefill/check-prefill-positions.ts` 拿 `text.length` 比有沒有超出原文 | 資料集裡的位置被當成 UTF-16：文字有表情符號時，預覽的標示會往前偏，終點附近的可能誤判            | **要**，在 #778：預填與工作區共用同一段讀法。換算要在 Worker 做，因為主執行緒拿到的文字可能被截斷；長度也要改給碼位數；錯誤清單顯示的位置維持資料集原本的數字 |
| 同一個預覽裡的圈選、吸附與相交（`span-text.tsx`、`snap-selection.ts`、`span-rules.ts`）                                                                              | 畫面內部用 UTF-16，不外送                                                                        | 不必。畫面內部照用，存檔與讀檔時各換算一次，只在 `text-offsets.ts`                                                                                            |
| `docs/product/example-data/`                                                                                                                                         | 17 份都沒有表情符號，兩種單位相同。實體與關係三份的 `end` 是**包含**最後一個字，序列標註那份不含 | 資料不改；`scripts/sample-tasks/transform.mjs` 已經把前者加 1。它的檢查用 JavaScript 切片，加入有表情符號的範例時要改                                         |
| 規格 04-02、03-02 與 ADR-006 D3                                                                                                                                      | 只說「字元位置」「終點不算」，沒有單位                                                           | 要各補一句：上傳資料的人必須知道。這是規格的字，由主 session 走文件 PR，本單不改                                                                              |

在 #778 之前，含表情符號的資料集在新增任務的預覽會標偏，但不影響任何存下來的東西。

## 重新指派與排除

兩個動作都由 `ClosingActionRunner.run` 擁有交易，`task_role` 是專案負責人。

| 順序 | 做什麼                                                                                                         | 不成立時                                                                                         |
| ---: | :------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------- |
|    0 | 排除原因：去掉前後空白後 1 到 500 字、不含 NUL；以任務加名額查出是哪一次執行                                   | `400 TASK_ANNOTATION_EXCLUSION_INVALID`；查不到是 `404`                                          |
|    1 | `lock_task`，再確認仍是專案負責人（`run` 第 1、2 步）                                                          | `404` 或 `403`                                                                                   |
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
- **重新指派**改受派者與 `updated_at`，並把同一個名額還沒作廢的草稿轉成 `abandoned`（規格 §未指派的標記作業 第 13 條）。退回時已經做過，正常是 0 列。退回自誰與原因留著不清
- **重送優先**：先看重送，再做其他檢查。重新指派看名額現在是不是在那個人名下、沒有排除；**他已經提交也算**，照樣回 `200`，因為要的結果成立了。排除看紀錄是不是同一個人、同樣的原因寫的。名額在**別人**名下、已被排除，或排除是別人寫的、原因不同：`409 TASK_ANNOTATION_SLOT_CHANGED`
- **入口的大小**：後端對 JSON 內容的上限是 2 MiB，超過回自己的 `413`；但 Nginx 預設 1 MiB，會先回 HTML 的 `413`。`frontend/nginx.conf` 放寬到 3 MiB 的那一條路徑清單加上 `task-publications`（發布本來就漏了，在這裡一起修）、`task-annotation-reassignments` 與 `task-annotation-exclusions`。驗證：在 compose 對三條路徑各送一個 1.5 MiB 與一個 2 MiB 加 1 位元組的內容，都得到平台的錯誤外層
- **回應**帶任務現在的狀態，commit 之後另外讀一次，因為 `run` 不說有沒有觸發完成。前端用它判斷試標是不是跟著結束了
- **稽核**：`task_annotation.reassigned`（新的受派者）與 `task_annotation.excluded`，都帶階段與回合、對象是名額；不含樣本、姓名與原因。不寫 `annotation_history_event`：它的 `excluded` 是例外池排除，不是這個
- 成員清單的未完成筆數、概覽的條件都從同一組表算，不必另外通知

### 退回時記下是誰

`release_unsubmitted` 在把受派者改成空值的**同一句** `UPDATE` 寫 `released_from_membership_id`（原本的受派者）與 `release_reason`（`lapse.kind`）。先停用再移除時，移除那一次他手上已經沒有名額，所以自然仍是「成員已停用」。本單上線之前退回的兩欄都是空值，畫面寫「未知」（決定 4），migration 不猜。

### 並行

鎖的順序沿用既有的：`task` → 成員資格 → 名額 → 標記紀錄。

| 同時發生                               | 結果                                                                                                                                                                                      |
| :------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 兩位負責人處理同一筆                   | 後到的等任務的鎖，之後的每一句都看得到先到的結果：`409 TASK_ANNOTATION_SLOT_CHANGED`，什麼都沒寫。選了同一個人時見 P3                                                                     |
| 選的人同時被停用或移除                 | 成員異動也鎖任務。停用在先：第 4 步拒絕。重新指派在先：接著的停用會把這個名額一起退回，來源成員變成新的那個人                                                                             |
| 選的人同時在提交別的作業               | 提交不鎖任務，只鎖自己的成員列與自己的名額；這個名額還不是他的，兩邊不會互相等。改受派者時外鍵只拿成員列的 `KEY SHARE`，和提交改 `last_activity_at` 不衝突                                |
| 舊分頁提交一個已經被退回的名額         | 提交要求受派者是自己，本來就不成立                                                                                                                                                        |
| 排除是最後一件事，同時有人審完最後一個 | 兩個都經過 `run`，後到的看到全部做完，只轉換一次。必跑 `assert_two_last_actions_complete_once`；重送必跑 `assert_last_action_replays`                                                     |
| 回合結束、任務完成或退回草稿           | 未指派又沒排除的名額會擋住試標完成與結案，退回草稿只能從等待 IAA 確認開始，所以正常流程裡名額一定先被處理掉，會得到 `TASK_ANNOTATION_SLOT_CHANGED`。`TASK_ANNOTATION_RUN_CLOSED` 是第二道 |

SQLite 只有一個寫入者，上面都是整筆先後執行。兩種資料庫都跑，PostgreSQL 用兩條真的連線。

## 審核單位的狀態

`unit_state(slot)` 回一段 SQL 運算式，值是 `pending`、`disputed`、`finalized`；只對已提交的名額有意義。結果表、細項、審核狀態的篩選都用它，所以篩選 20 萬筆是資料庫的工作，不必逐筆問。

- 現在的實作 `SubmittedAwaitReview`：`counts` 不變，`unit_state` 固定是 `pending`
- **爭議項的個數**：規格要「待仲裁」與「最終例外待處置」兩個數，#1147 的 `ReviewCounts` 只有後者。本單加 `arbitration_items`，沒有預設值，所以 #1229、#781 不能忘了給
- 契約檢查**擴充 #1147 放在 `tests/support/closing.py` 的那一份**，不另建：對同一次執行，把每個單位的 `unit_state` 數起來，必須等於 `counts` 的待審與爭議；剩下的等於已定稿。#1229、#781 換實作時必跑

### 給後面的位置

只寫接在哪裡，本單不為它們做任何東西。

| 誰          | 接在哪裡                                                                                                                                                      |
| :---------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| #1229、#781 | 換掉 `REVIEW_PROGRESS` 的實作；#1229 另外填審核員那幾列的三個數字                                                                                             |
| #1259       | 裁定與例外池各有自己的端點，不放進進度的回應；歷程加在結果表子列的 schema；審核員篩選的選項。它們的寫入用同一個 `run`                                         |
| #1260       | 自己的端點與自己的分頁。讀答案要經過 `AnswerReader`；它是背景工作時，要另外決定怎麼建立看的人。**它的說明區是第一個看得到排除紀錄的地方**（S226、S229、S230） |
| #771、#785  | 填速度、剩餘時間與風險等級，欄位已經在回應裡、現在是 `null`                                                                                                   |

## 資料量

以 20 萬筆樣本、每筆 3 個名額（60 萬個名額、47 萬份紀錄）的假資料量過，SQL 是手寫的原型，2026-12-23。**當時主機很忙，平均負載 25 到 60**，所以只能看量級，不能當驗收數字。

| 讀取                       | PostgreSQL 16 |                     SQLite，現在的索引 | SQLite，加了新索引 | 用到的索引                                                                                     |
| :------------------------- | ------------: | -------------------------------------: | -----------------: | :--------------------------------------------------------------------------------------------- |
| 一次執行的合計             | 0.3 到 0.7 秒 |                            1.8 到 6 秒 |      2.1 到 2.3 秒 | 名額的三欄唯一鍵、新索引                                                                       |
| 每位成員的合計             |   1.8 到 5 秒 |                         **6 到 50 秒** |      4.7 到 5.2 秒 | `(task_id, assignee_membership_id)`、新索引                                                    |
| 結果表，有篩選             |     2 到 5 秒 |                             4 到 11 秒 |       4.6 到 10 秒 | 名額的 `(task_run_id, dataset_item_id, slot_no)`、新索引                                       |
| 結果表，沒有篩選           | 0.9 到 2.3 秒 | 第一頁馬上，後面與總筆數 0.8 到 2.1 秒 |               相同 | `task_run_item (task_run_id, list_position)`、名額的 `(task_run_id, dataset_item_id, slot_no)` |
| 未指派，第 25,000 筆起     |        0.1 秒 |                                 0.1 秒 |               相同 | `(task_id, assignee_membership_id)`，受派者是空值                                              |
| 一位成員的細項，翻到很後面 |        0.2 秒 |                          0.2 到 0.5 秒 |               相同 | 同上                                                                                           |

- **加一個索引** `ix_annotation_record_run_assignment_status_submitted`：`annotation_record (run_id, assignment_id, status, submitted_at) WHERE status <> 'abandoned'`。數名額時只需要狀態與時間，沒有它，SQLite 每一份都要把整份答案讀進來才找得到這兩欄。PostgreSQL 看不出一致的差別。代價是每次存草稿與提交多寫一個索引；沒有選的做法是在名額上另存一份狀態，那會有兩個真相
- 沒有篩選時走另一條查詢：照清單位置翻頁，只問每筆樣本「有沒有一個沒被排除的名額」（`EXISTS`），不彙總。反過來先找出全部被排除的樣本再扣掉，PostgreSQL 只要 0.1 秒，但 SQLite 要 4 到 9 秒，所以不用
- 有篩選時，總筆數和那一頁用同一句（`count(*) OVER ()`）；頁碼超過而沒有列時才補問一次
- **SQLite 上，讀取期間別人的寫入要等**（`read_snapshot` 的既有限制），#1199 把等待上限改成 30 秒。所以慢的讀取不只是自己慢
- **上限與量測**（clarification Q2）：每一次讀取，PostgreSQL 5 秒、SQLite 10 秒。在**閒置的** 1 GB、2 顆 CPU 容器裡量，新索引建好之後、做畫面之前：

  | 大小           | 資料                            |
  | :------------- | :------------------------------ |
  | 200,000 個名額 | 正式標記，200,000 筆樣本各 1 個 |
  | 600,000 個名額 | 試標，200,000 筆樣本各 3 個     |

  四個讀取端點都量：沒有篩選、篩選最重的組合、第一頁與最後一頁；量整個請求，不只量 SQL，另記回應的大小。任何一個超過就停下來回報，不自己調上限、改規格或存計數

- **寫入等得到**：一個 SQLite 的整合測試讓標記結果的讀取在快照裡停 6 秒（比 #1199 之前的 5 秒長），同時送一次重新指派；它要在 30 秒內成立，不得回「資料庫忙碌」。量測時另外在 600,000 個名額上，讀取進行中送一次寫入，同樣要在 30 秒內成立
- 一頁最多 100 筆樣本，一筆最多 1 MB（#1199 的上限），所以文字每 20 筆讀一批、挑完就丟，不會一次放 100 MB。摘要在回應裡截到 1,000 個碼位
- **答案不截**，一頁最多是 100 筆樣本的全部作答；和下面的量測一起量回應的大小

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
  Router->>S: list(grant, filters, limit, offset)
  S->>DB: read_snapshot 開始
  S->>A: open(grant)
  S->>DB: 目前這一輪、有沒有任何提交
  S->>DB: 一頁樣本與總筆數（條件、排序都在 SQL）
  S->>DB: 這一頁的子列：狀態、時間、審核狀態，沒有內容
  S->>A: read(viewer, 這一輪凍結的設定, 已提交的單位)
  A->>DB: ANSWER_POLICY.withheld：自己還沒提交的是哪幾筆
  A->>DB: 讀其餘的，status = 'submitted'
  S->>T: read(凍結的設定, 這一頁的樣本)
  opt 這個行程還沒問過這個版本
    T->>DB: id 是不是每個檔案都可公開、每一筆都有值（只回一個布林）
  end
  T->>DB: 點名的公開欄位
  S->>S: 依呈現方式算分布與上下界
  S-->>Client: 200（草稿只有狀態，審核狀態是 null）
```

成員標記細項（S249–S251）走同一條路，差別只在「一頁已提交的名額」換掉前兩句，也不算分布。

## 測試

後端整合測試用真的路由、兩種資料庫。「產品」是用產品的操作做出資料；「準備」是把提交直接寫進既有的表，#779 之後要用真的提交再跑一次。

| 列                           | 主責層與資料                                                      | 測什麼                                                                                                                                                     |
| :--------------------------- | :---------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S224、S228、S231             | e2e；產品                                                         | 停用一位標記員，看欄位、沒有撤回入口、各塊的順序                                                                                                           |
| S232                         | e2e；**準備**：到第二個回合與正式標記要先有完成的回合             | 切換回合，整塊換掉                                                                                                                                         |
| S225                         | integration；產品                                                 | 停用、已移除、審核員、已有同一筆、移除後加回來的人都不能選，直接送也被拒絕                                                                                 |
| S226                         | integration；產品的排除，**在資料庫看**                           | 送出排除之後讀那一列：排除者、時間、原因、名額；由名額推出階段、回合與樣本。沒有任何端點回傳它                                                             |
| S227                         | integration；**準備**                                             | 有提交又有排除：分母、分布都不含。IAA → #784                                                                                                               |
| S229、S230                   | integration；**準備**，產品永遠做不出來（矛盾 1），**在資料庫看** | 直接寫出「排除加未指派」「排除加已提交」兩種名額，以狀態運算式讀回來都是已排除，排除那一列還在；另跑排除、提交、受派者、草稿的全部組合，兩種資料庫結果相同 |
| S233、S234、S253、S254       | integration 管數字，e2e 管順序；**準備**                          | 摘要、概覽、成員管理、結果表四處對同一份資料一致；四項與六項分開、沒有相加                                                                                 |
| S243、S244、S245、S248       | e2e；**準備**                                                     | 欄位、預設排序、換排序、`資料不足`。依速度 → #771                                                                                                          |
| S246、S249、S250、S251、S330 | e2e；S330 用產品，其餘**準備**                                    | 展開、欄位、分頁獨立、換人回第 1 頁、剛加入的人                                                                                                            |
| S252、S309                   | e2e；產品                                                         | 草稿任務，與剛發布還沒提交的任務                                                                                                                           |
| S298、S302、S308             | e2e；S298、S308 只要發布過，S302 **準備**                         | 篩選列、階段欄、沒有操作按鈕                                                                                                                               |
| S301、S303、S304、S306、S310 | unit 管統計與上下界，e2e 管畫面；**準備**                         | 每一種呈現方式與好幾種輸出類型；S303 至少四位標記員                                                                                                        |
| S28、S72、S335               | e2e；產品                                                         | 兩組參數互不影響；網址只有識別碼與座標                                                                                                                     |
| S155                         | integration；**準備**                                             | 改輸出類型、發布、提交之後，結果只列目前三組選擇的類型                                                                                                     |
| S179                         | integration；提交的那一筆**準備**，停用用產品                     | 已提交的仍在合計與成員進度表；他不在可以派的名單                                                                                                           |

- 準備資料：#1147 的 `submit-work` 加一個選項，依任務設定寫入每一種呈現方式的合法答案；e2e 的三道防線不變
- S226、S229、S230 規格寫「查看那一筆」，但這一頁沒有看得到已排除作業的地方。`acceptance.md` 要寫明是用資料庫與狀態運算式驗的，並移交 #1260 在說明區看一次
- 一頁 100 筆、每筆 3 位標記員（300 份答案）的標記結果回 `200`，答案一份不少
- 摘要剛好 1,000、1,001 個碼位，與邊界上是表情符號：後兩種恰好 1,000 個碼位加「…」，不切壞字。樣本編號以 200、201 個碼位同樣測一次
- 樣本編號：同一個版本有兩個檔案，只有一個的 `id` 受保護時，未指派清單、細項與標記結果的每一列都是位置；兩個都可公開而且每一筆都有值時，每一列都是 `id`；有一筆沒有值，或用途是輸出時，每一列都是位置
- `tests/integration/dataset/test_public_columns.py`，兩種資料庫：上方「算不算有值」的每一種情況各一例；另有一筆的別的欄位含 `U+0000`、單獨的代理字元、文字 `\\u0000`，都不影響結果。用 SQL 監聽確認：同一個版本問第二次沒有任何查詢；分類不符時不讀 `dataset_item`；草稿問兩次就查兩次；查詢失敗之後再問會重查。上限以小的數字測一次。每個測試前清掉記住的答案
- 沒有選階段時的預設：試標中、等待 IAA 確認、正式標記中、已完成各一次，後兩種是 `official`
- #1147 的 `test_iaa_isolation.py` 逐字比對介面描述裡含 `iaa` 的名稱，而且連個數都算：`TaskStageData.iaaStatus` 是第二個，名單要加一筆，並斷言它只在這兩個 schema。主規格 `iaa-calculation` 的那一條由 specs 改
- 讀到一半有人提交、排除、停用或發布：各跑一次，合計與各列仍相等（沿用 `test_task_overview_snapshot.py` 的做法）
- 並行：上方表格的前四列，加 #1147 的兩個共用斷言
- 授權：S10 的八種情形乘六個端點；兩個動作另加審核員、審核員兼標記員、等鎖時被移除的負責人，都沒有任何一列改變

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`

| 節                                  | 異動 | 摘要                                                                            |
| :---------------------------------- | :--- | :------------------------------------------------------------------------------ |
| §03-03 標記進度與標記結果（規劃中） | 新增 | 分層、答案的唯一出口、兩個動作的順序、類別圖與「標記結果表是兩層」的時序圖      |
| §模組一覽                           | 修改 | 六個端點（規劃中）                                                              |
| §預期的跨模組呼叫                   | 修改 | `task` → `dataset` 多兩個用途：讀公開欄位的值、問某一欄是不是都可公開而且都有值 |
| §決策紀錄                           | 新增 | 一列，標為規劃                                                                  |

`error-codes.mdx` 與 `endpoint-authorization.mdx` 的異動寫在 `api-contract.md`。

## 資料模型異動

- 字典：`docs/diagrams/architecture/data-table-dictionary.mdx`
- ER：`docs/diagrams/architecture/database-schema.er.json`

| 表                           | 異動               | 欄位／索引                                                                                                                                                                                              | 波及的表                                                    | Alembic migration 可逆                                                                                                          | SQLite 與 PostgreSQL 的差異                                                                                                                                                                                       |
| :--------------------------- | :----------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :---------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------ | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `task_annotation_assignment` | 加兩欄             | `released_from_membership_id` `uuid` 可空、單欄 FK → `task_membership.id`、RESTRICT；`release_reason` `varchar(16)` 可空、CHECK 限 `disabled`／`removed`；CHECK 兩欄同時為空或同時非空。不加索引        | `task_membership`（被參照，結構不變）；指向名額的子表都不變 | 可以：兩句 `DROP COLUMN`，先拿掉 `release_reason`。已經記下的來源成員與原因會遺失、補不回來，之後又寫「未知」；其他資料不受影響 | 同樣是 `ADD COLUMN`，不重建表。名額被別的表以 RESTRICT 指向又有列，SQLite 加不了複合 FK，所以用單欄。加欄、兩個 CHECK、FK 與拿掉欄位都在 SQLite 3.45 試過；FK 名稱的比對照 `task.current_run_cycle_id` 的寫法處理 |
| `task_annotation_exclusion`  | 開始寫入，不改結構 | 照 #1147 的五欄                                                                                                                                                                                         | 無                                                          | 不需要；但從這時起，降到 #1147 之前會遺失排除證據                                                                               | 無                                                                                                                                                                                                                |
| `annotation_record`          | 加一個索引         | 部分索引 `ix_annotation_record_run_assignment_status_submitted`（`run_id`、`assignment_id`、`status`、`submitted_at`，`status <> 'abandoned'`）。`answer_payload` 的 `value` 鍵名寫進字典，不是結構異動 | 無                                                          | 可以：`DROP INDEX`，沒有資料遺失                                                                                                | 兩邊同一句 `CREATE INDEX … WHERE`。建立時會擋住寫入，47 萬份連同另一個試用的索引約 4 秒                                                                                                                           |

一個 revision，接在 #1147 與 #1199 的 revision 之後；那兩個現在各自接在 `e2c94b7d10a6` 後面，後合併的那一張要改接，本單接在兩張都合併之後的最後一個。既有資料不補值。

字典的規模改成 412 欄、49 個單欄 FK；表數不變，索引不計數。#1147 與 #1199 的分支各自改了同一批統計數字，合併時要重算，不能只選一邊。

## 給使用者的介面說明

`app/core/` 只在 `audit_registry.py` 多兩個動作，不加函式。

| 項目           | `task_annotation.reassigned`、`task_annotation.excluded`                               |
| :------------- | :------------------------------------------------------------------------------------- |
| 例外歸哪一類   | `AuditEntryError`：程式寫了沒登錄的動作或欄位，伺服器故障 `500`；沒有呼叫端的 callback |
| 同步或 async   | 同步、不做 I/O，只把一列加進 session                                                   |
| 失敗後誰負責   | `ClosingActionRunner` rollback；不重試                                                 |
| 生命週期與邊界 | 登錄表唯讀；紀錄活在 `run` 的交易裡                                                    |
| 下一個呼叫者   | 沒有；#1259 的裁定另外登錄自己的                                                       |

另外四個不在 `core`、但別的單會用的：

| 項目           | `AnswerReader`                                                                                                                                             | `dataset` 的 `public_values`                                                  | `dataset` 的 `is_public_in_every_record`                                           | `REVIEW_PROGRESS.unit_state`   |
| :------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------- | :--------------------------------------------------------------------------------- | :----------------------------- |
| 例外歸哪一類   | `open` 的 `404`、`403` 是使用者的拒絕；答案形狀不合、一次給超過 100 筆**樣本**、`AnswerPolicy` 自己丟的都是 `500`。一筆樣本有幾份不限，內部每 100 份一批讀 | 超過 100 筆或欄位清單是空的：程式錯誤。沒有那個欄位的樣本，結果裡就沒有那個鍵 | 沒有那個版本是程式錯誤，`500`；分類讀不出來時丟例外，不猜                          | 不丟例外，只組運算式           |
| 同步或 async   | async，只讀                                                                                                                                                | async，只讀                                                                   | async，只讀                                                                        | 同步                           |
| 失敗後誰負責   | 呼叫端的 `read_snapshot` 會 rollback                                                                                                                       | 同左                                                                          | 同左                                                                               | 不適用                         |
| 生命週期與邊界 | `AnswerViewer` 只在同一個快照裡有效，不得保存或跨請求                                                                                                      | 回傳純值，`repr` 不含內容                                                     | 回傳布林，不得進回應或 log；已定版的答案活到行程結束或被擠掉，跨請求共用，不跨行程 | 只能用在同一個查詢裡的名額欄位 |
| 下一個呼叫者   | #1259 的歷程、#1260 的匯出                                                                                                                                 | #775、#777 讀項目                                                             | #773 的標記清單                                                                    | #1229、#781 換實作             |

## 權限檢查點

| 動作           | 第 2、3 步                                               | 第 4 步與之後                                                                                         |
| :------------- | :------------------------------------------------------- | :---------------------------------------------------------------------------------------------------- |
| 四個讀取       | `task.detail.view`：沒有生效角色 `404`；只有標記員 `403` | `AnswerReader.open` 在快照裡再確認角色；答案由 `ANSWER_POLICY` 決定先不顯示哪幾筆                     |
| 可以派給誰     | 同上                                                     | 不是專案負責人時是 `null`                                                                             |
| 重新指派、排除 | 同上                                                     | `TASK_LEADER_ONLY` `403`，先於讀 body；不看「編輯任務設定」那一格（題目 1）；`run` 鎖住之後再確認一次 |

沒有超出 PRD §權限矩陣「03 任務詳情」：專案負責人 `R/E`、審核員 `R`、標記員 `—`。

**標記員為什麼到不了答案**：六個端點在第 3 步就拒絕他，矩陣也打不開（標記員那一格在 PRD 上限外）。兼任專案負責人或審核員的人看得到別人已提交的答案，例外是自己還沒提交的那一筆（§自己還沒提交的那一筆）；標準答案與測試集標記則是任何人都沒有。

## 風險

| 風險                                                       | 處理                                                                              |
| :--------------------------------------------------------- | :-------------------------------------------------------------------------------- |
| 大任務在 SQLite 上讀得慢，而且擋住別人寫入                 | 加上新索引；照 §資料量 的上限與兩種大小量，超過就停下來回報；另有寫入等得到的測試 |
| 摘要與未指派清單是兩個請求，中間有人動作時，筆數可能差一次 | 兩邊用同一個狀態運算式；動作之後前端兩個一起重讀。每一個回應自己內部一定一致      |
| #1147、#1199 還沒合併，介面可能再變                        | 本文只用到它們寫明給 #1258 的介面；認領時先對一次 §規劃之間的出入                 |
| 準備的答案形狀和 #779 真的寫的不同                         | 形狀在字典，檢查在 `answer_values.py`，兩邊共用同一份案例                         |

## 規劃之間的出入

| #   | 出入                                                                                               | 處理                                                                                                                                                                     |
| :-- | :------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| C1  | 「尚無審核資料」原本寫在 #1147 概覽的 service                                                      | #1147 的 4.1 提供 `review_data_exists`，概覽與標記進度都呼叫它，見 §需要 #1147 給的                                                                                      |
| C2  | #1147 的 `ReviewCounts` 只有待審、爭議、例外；規格這一頁還要「待仲裁」的爭議項數                   | 加必填的 `arbitration_items`                                                                                                                                             |
| C3  | #1147 的 `run` 不說有沒有觸發完成；`ui-design.md` 要知道任務狀態變了沒有                           | commit 之後另讀一次任務狀態，不改 `run`                                                                                                                                  |
| C4  | #1199 說 `dataset` 給 `task` 的型別沒有任何內容欄位                                                | 本單加 `public_values`，是第一個會回內容的函式；`is_public_in_every_record` 只回布林。自己加一個單元測試鎖住它回傳的東西：只有點名的欄位，假的受保護欄名點名了也拿不到值 |
| C5  | 字典說畫面的「樣本 ID」是 `dataset_item.id`；規格 04-01 第 1、31 條說是資料的 `id`，不能給就用列號 | 規格優先，以整個版本決定，見 O2。字典那一格 #1199 也改過，實作時在合併後的版本上改                                                                                       |
| C6  | 規格 03-03 §資料欄位 說摘要只取輸入或背景；04-01 第 30、31 條說取不到就退回 `id` 再退回列號        | 照 03-03，見 O3                                                                                                                                                          |

### 需要 #1147 給的

都在 `backend/app/modules/task/`。`review_data_exists` 由 #1147 的 4.1 照下面的名稱與簽章提供，其他照它的規劃。

| 模組                                               | 名稱與簽章                                                                                                                                                        | 用在哪裡                           |
| :------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------- |
| `closing.py`                                       | `ClosingAction(task_id: UUID, run_id: UUID, principal: Principal, task_role: TaskRole, stale: type[AppError])`、`LockedRun`（六欄）、`Replayed[T](value: T)`      | 兩個動作                           |
| `service/closing_actions.py`                       | `ClosingActionRunner.run[T](action, write: Callable[[LockedRun], Awaitable[T]], *, replay: Callable[[UUID], Awaitable[Replayed[T] \| None]] \| None = None) -> T` | 兩個動作                           |
| `service/run_progress_reader.py`                   | `RunProgressReader.read(task_id: UUID, run_id: UUID \| None) -> RunProgress \| None`；`ReviewProgressReader`、`REVIEW_PROGRESS`                                   | 摘要                               |
| `run_progress.py`                                  | `RunProgress`（六個整數）、`ReviewCounts`；`repository/run_progress.py` 的 `SlotCounts`（三個整數）                                                               | 同上                               |
| `run_progress.py`                                  | **`review_data_exists(progress: RunProgress) -> bool`**：`progress.submitted > 0 or progress.unassigned + progress.unsubmitted == 0`                              | 概覽與標記進度共用「尚無審核資料」 |
| `round_agreement.py`                               | `round_agreement(output_types, result, targets) -> RoundAgreement`；`schemas/overview.py` 的 `TaskRoundAgreementData`                                             | 每個階段的結果與 IAA               |
| `models/exclusions.py`；`tests/support/closing.py` | `TaskAnnotationExclusion`；`assert_two_last_actions_complete_once`、`assert_last_action_replays`                                                                  | 排除；必跑的測試                   |

本單自己加在 #1147 的程式上：`ReviewCounts` 與 `RunProgress` 的 `arbitration_items`；`SlotCounts` 與 `RunProgress` 的 `excluded`（必填，#1147 的測試只在建立這兩個物件的地方補值，判斷不改）；`ReviewProgressReader.unit_state`；合計改用 `repository/slot_states.py`；commit 之後另讀任務狀態。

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
