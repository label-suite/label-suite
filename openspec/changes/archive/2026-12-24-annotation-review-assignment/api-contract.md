# API Contract

本次無 API 變更：沒有新增或修改端點、欄位或型別。`openapi.json` 與前端產生的 client 只差一段說明文字：`TaskMembershipImpactData` 的 `reviewer_shortfall` 改寫成「之後沒有別人可以分到審核」，照停用前警告的新條件。

- 為什麼沒有：本單是六張單共用的底座。清單由 #776、工作區由 #1228、鎖定由 #1319、送出審核由 #1229、裁定由 #1259、仲裁由 #1350 各自開端點，各自訂角色與遮蔽。
- **同樣的欄位、真的數字**：`getTaskMemberOverview`、`getTaskMembershipImpact` 與成員異動的回應裡，審核負荷與未指派的審核筆數不再固定是 0。欄位、型別、誰看得到都不變。
- **同樣的端點多做一件事**：`updateAnnotationSubmission`、`createTaskMembership`、`updateTaskMembershipStatus`、`deleteTaskMembership`、`createTaskInvitationAcceptance`。沒有新的錯誤碼；沒有審核員可以分派不是錯誤，送出的回應看不出來。

## 常駐文件異動

本次無常駐文件異動（`error-codes.mdx`、`endpoint-authorization.mdx` 都不變）。

## 給後面的單

不是 HTTP 契約，是 Python 介面，由 `app.modules.task.service` 匯出；標明 repository 的只給 service 用。都是 async、收呼叫端的 Session、不 commit；資料庫例外原樣往上。

### 指派

```python
class ReviewAssignment:
    def __init__(self, db: AsyncSession) -> None: ...

    async def unit_submitted(
        self, task_id: UUID, run: RunningRun, assignment_id: UUID
    ) -> tuple[UUID, ...]: ...

    async def reviewer_available(
        self, task_id: UUID, membership_id: UUID, *, joined: bool
    ) -> tuple[UUID, ...]: ...

    async def hand_over(
        self, task_id: UUID, membership_id: UUID, at: datetime
    ) -> tuple[UUID, ...]: ...

def after_reviews_assigned(task_id: UUID, run_id: UUID, reviewers: tuple[UUID, ...]) -> None: ...
```

| 項目                     | 約定                                                                                                                                           |
| :----------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------- |
| 回傳                     | 這一次新分到工作的審核員成員資格，不重複。沒有人分到是空的，不是錯誤                                                                           |
| `unit_submitted`         | **只在第一次送出**呼叫，在寫完紀錄與歷程之後、commit 之前；`run` 是名額所屬的那一次執行。已經有這個單位時 `IntegrityError`，是呼叫端的程式錯誤 |
| `reviewer_available`     | 呼叫端已經鎖住任務、寫好成員資格。`joined` 是真的代表新加入，要排進名冊；草稿時什麼都不做                                                      |
| `hand_over`              | 只由交接處理器呼叫                                                                                                                             |
| 鎖                       | 這三個方法會鎖 `task_run`。呼叫之後**不得**再去鎖任務、成員資格或名額                                                                          |
| `after_reviews_assigned` | commit 之後呼叫；不得丟例外；#740 接在這裡。不帶是哪一筆，也不帶數量                                                                           |

### 單位的狀態與列舉

```python
type ReviewUnitState = Literal["pending", "disputed", "finalized"]

# repository/review_units.py
def unit_state(assignment_id: ColumnElement[UUID]) -> ColumnElement[str]: ...
def review_units(task_id: UUID, run_id: UUID) -> Select[ReviewUnitColumns]: ...

@dataclass(frozen=True, slots=True)
class ReviewUnitRow:
    assignment_id: UUID
    dataset_item_id: UUID
    list_position: int
    slot_no: int
    annotator_membership_id: UUID
    reviewer_membership_id: UUID | None
    state: ReviewUnitState
    reviewed: bool
```

- `unit_state` 可以選、篩、分組；沒有單位時是 SQL 的 `NULL`，也就是還沒送出。
- `review_units` 是**唯一的列舉**：照清單順序、同一筆照名額順序，欄位就是 `ReviewUnitRow`。#776 與 #1228 在它上面加條件與分頁，不另寫排序。`annotator_membership_id` 是那一份已送出紀錄的作者，不是現在的受派者。
- 不含決策、理由、修正值，也不說有沒有草稿。

### 給各單的事實

```python
# service/review_facts.py
async def find_unit(db: AsyncSession, task_id: UUID, assignment_id: UUID) -> ReviewUnitRow | None: ...
async def lock_unit(db: AsyncSession, task_id: UUID, assignment_id: UUID) -> ReviewUnitRow | None: ...
async def reviewed_by(db: AsyncSession, assignment_ids: Collection[UUID]) -> Mapping[UUID, UUID]: ...
async def review_lock(db: AsyncSession, assignment_id: UUID) -> ReviewLock: ...

@dataclass(frozen=True, slots=True)
class ReviewLock:
    reviewed: bool
    finalized: bool
```

| 函式          | 給誰                                       | 約定                                                                                                                                                                                                                                 |
| :------------ | :----------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `find_unit`   | #1228                                      | 歸不歸我：比 `reviewer_membership_id`                                                                                                                                                                                                |
| `lock_unit`   | #1228 存草稿、#1229 送出審核、#1259、#1350 | 以寫回同一個值的 `UPDATE` 鎖那一列，再讀；兩種資料庫都會一前一後。只存草稿時它要是交易的第一句。拿到之後才判斷仍歸他、仍待審。沒有先鎖名額的人，拿到之後不得新增外鍵指向名額的列，只能指向單位。#1229 另外要先鎖名額並比對答案的版本 |
| `reviewed_by` | #776、#774、#1350、#1259                   | 單位 → 送出過審核的那個人的**帳號**。沒有審核過的不在裡面。以帳號為準，重新加入的人仍算審過（第 5 題）。**只在後端判斷資格用，不得放進回應**                                                                                         |
| `review_lock` | #1319                                      | 給標記員那一側：只有兩個是非，不說是誰、結果是什麼。還沒送出時兩個都是否                                                                                                                                                             |

仲裁資格與「仲裁者是不是全都審過」由 #1350、#1259 以 `ReviewRosterRepository.effective` 加 `reviewed_by` 判斷，本單不先寫。

### 要由後面的單加的寫入

只能加在這兩個檔案，欄位的意義見 `system-design.md` §資料：

| 單           | 加在                                         | 寫什麼                                                                                                            |
| :----------- | :------------------------------------------- | :---------------------------------------------------------------------------------------------------------------- |
| #1228        | `repository/review_drafts.py`                | 本人的草稿：讀、存（比對草稿的 `version`）。每個方法都必填 `reviewer_membership_id`                               |
| #1229        | `repository/review_units.py`，修訂另一個檔案 | 一次交易：新增修訂；`review_version` 加一、`reviewed_at`；全部通過而且沒有改過答案時 `settled_at`；本人的草稿失效 |
| #1350、#1259 | `repository/review_units.py`                 | 最後一個爭議項解決時 `settled_at`                                                                                 |

### 接點的狀況

| 接點                        | 本單                                      | 之後                                                     |
| :-------------------------- | :---------------------------------------- | :------------------------------------------------------- |
| `REVIEW_PROGRESS`（#1147）  | `RecordedReviews`：待審、爭議是真的       | #1350 換例外的數字；#1258 加 `unit_state` 與待仲裁的項數 |
| `TASK_WORKLOAD`             | 待審、已完成、未指派是真的                | #1350、#1259：待仲裁、例外                               |
| `REVIEW_STANDINGS`（#774）  | `reviews`：單位歸他，或他的帳號送出過審核 | `arbitrates`、`arbitrated`、`rules` 仍是否               |
| `MEMBERSHIP_LAPSE_HANDLERS` | 多 `ReviewerWorkRelease`                  | —                                                        |
