# System Design

本文件是 change `task-lifecycle`（issue #1147）的後端設計，接在 #1146（change `trial-rounds`）的分支後面。用詞沿用 `system-analysis.md`：輪、回合、收尾動作、完成檢查、達標；「名額」是一筆指派（`task_annotation_assignment` 的一列）。欄位與錯誤碼的全文在 `api-contract.md`。

需求分析留下的八題已由主 session 定案（[#1147 留言](https://github.com/label-suite/label-suite/issues/1147#issuecomment-7955601520)），本文照做，不再列為待決。

## 決定

| #   | 決定                                                                                                               | 理由                                                                                             |
| :-- | :----------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------- |
| L1  | 收尾動作不呼叫「檢查」，而是把自己的寫入**交給** `ClosingActionRunner.run`；鎖、寫入、檢查、commit、送出都在它裡面 | 順序寫死在一個地方；經過 `run` 的動作排不錯，也漏不掉檢查。有沒有經過 `run` 由並行測試與審查守   |
| L2  | 五種數字只由 `RunProgressReader` 讀，條件清單、完成檢查與結案共用                                                  | 同一個數字有兩份算法，遲早一邊說做完、一邊說沒有                                                 |
| L3  | 審核那三個數字只有一個接點 `REVIEW_PROGRESS`；現在的答案是「待審核＝已提交、爭議 0、例外 0」                       | 審核紀錄還不存在，所以每一筆已提交的都還在等審核，也不可能有爭議。這是事實，不是暫代值           |
| L4  | 本單建 `task_annotation_exclusion`，照字典的五欄；只讀不寫                                                         | #1258 直接寫入，不必再改同一張表                                                                 |
| L5  | 兩個端點：`createTaskCycleClosure`（退回草稿、標記完成）與 `createTaskIaaRetry`                                    | 前兩個都是「關掉目前這一輪」，鎖、比對、寫入相同，以 `kind` 區分；重試不關閉任何東西，也不改狀態 |
| L6  | 三個動作都帶畫面上看到的 `cycleNo` 與 `roundNo`；不帶重送鍵                                                        | 指名是哪一輪哪一回合，重複送出一定對不上，得到 `409`，不會多寫一次                               |
| L7  | 三個動作與收尾動作都用 `lock_task` 那一把鎖，鎖住之後再讀一次角色與狀態                                            | 和發布、成員異動、設定儲存同一把，所以任兩個都不會交錯                                           |
| L8  | 達標判定是一個純函式 `round_agreement`，門檻取自那一回合發布時的快照                                               | 05-02 之後用同一份；改設定不會改變舊回合的判定                                                   |
| L9  | 封存草稿改成先 `lock_task` 再封存，**前提是測試證明競態真的存在**                                                  | 沿用已經修好的那一段，不另寫一份「再確認一次」                                                   |

## 分層與類別

都在 `backend/app/modules/task/`。沒有新的跨模組呼叫，不加 `ignore_imports`。

| 層          | 檔案                                                                                | 狀態 | 做什麼                                                                                                                                        |
| :---------- | :---------------------------------------------------------------------------------- | :--- | :-------------------------------------------------------------------------------------------------------------------------------------------- |
| 值型別      | `closing.py`                                                                        | 新增 | `ClosingAction`、`LockedRun`、`Replayed`                                                                                                      |
| 純函式      | `run_progress.py`                                                                   | 新增 | `RunProgress`、`ReviewCounts`，以及試標完成與結案兩份條件清單                                                                                 |
| 純函式      | `round_agreement.py`                                                                | 新增 | 一個回合每種輸出類型達不達標、整個回合的結果                                                                                                  |
| Service     | `service/closing_actions.py`                                                        | 新增 | `ClosingActionRunner`，擁有收尾動作的交易                                                                                                     |
| Service     | `service/round_completion.py`                                                       | 新增 | `RoundCompletion`：完成檢查與自動轉換；commit 後的接點 `after_round_completed`                                                                |
| Service     | `service/run_progress_reader.py`                                                    | 新增 | `RunProgressReader`；`ReviewProgressReader`（Protocol）與接點 `REVIEW_PROGRESS`                                                               |
| Service     | `service/lifecycle.py`                                                              | 新增 | `TaskLifecycleService`：退回草稿、標記完成、重試                                                                                              |
| Service     | `service/overview.py`                                                               | 修改 | 進行中的條件清單、每一輪的關閉資訊、每種輸出類型的 IAA                                                                                        |
| Service     | `service/publication.py`、`schemas/publications.py`                                 | 修改 | 發布的請求加 `cycleNo`，和最新回合一起比對                                                                                                    |
| Service     | `service/refusal.py`                                                                | 修改 | `explain_refusal` 加參數 `role`，預設仍是專案負責人                                                                                           |
| Service     | `service/archiving.py`                                                              | 修改 | 見 §封存草稿；測試沒有失敗就不改                                                                                                              |
| Repository  | `repository/run_progress.py`                                                        | 新增 | 一句 SQL 數完一次執行的名額；`end_round`、`close_cycle` 兩個條件式寫入                                                                        |
| Repository  | `repository/rounds.py`                                                              | 修改 | `current_cycle` 多回合與執行的識別碼；`rounds` 多輸出類型、結果、門檻與這一輪的關閉資訊；`find_round`                                         |
| Repository  | `repository/memberships.py`                                                         | 修改 | `active_id(task_id, user_id, task_role)`                                                                                                      |
| Repository  | `repository/annotation_work.py`                                                     | 修改 | `open_annotation_counts` 扣掉已排除的名額                                                                                                     |
| Model       | `models/exclusions.py`                                                              | 新增 | `TaskAnnotationExclusion`                                                                                                                     |
| Schemas     | `schemas/lifecycle.py`（新增）、`schemas/overview.py`（修改）                       | —    | 見 `api-contract.md`                                                                                                                          |
| Router      | `router/lifecycle.py`                                                               | 新增 | 兩個端點                                                                                                                                      |
| 錯誤        | `errors.py`、`service/problems.py`、`task_create_rules.py`                          | 修改 | 兩個錯誤碼與條件的固定訊息；`CreateProblem.code` 是 `Literal`，新的規則代碼要加一組 `ClosureProblemCode` 進去，否則 `mypy` 不過               |
| 訊息        | `backend/app/i18n/zh-TW/messages.json`、`backend/app/i18n/en/messages.json`         | 修改 | 兩個錯誤碼的訊息，兩種語言的鍵要一致                                                                                                          |
| core        | `core/audit_registry.py`                                                            | 修改 | 三個原因碼                                                                                                                                    |
| 沿用        | `lock_task`、`StatusChangeWriter`、`IaaScheduleService`、`TASK_LEADER_ONLY`         | 不改 | 鎖、轉換加一筆紀錄、排入／重試／送出、第 4 步條件                                                                                             |
| 沿用 `core` | `require_permission`、`AuditRecorder`、`is_write_conflict`、`Clock`、`QUEUE_ERRORS` | 不改 | 已搜過 `app/core/` 與 `app/modules/task/`：沒有名額的合計、達標判定或收尾動作可以沿用；`workload.py` 數的是一位成員的工作，不是一次執行的進度 |

```mermaid
classDiagram
  direction LR
  class create_task_cycle_closure {
    <<router>>
  }
  class create_task_iaa_retry {
    <<router>>
  }
  class TaskLifecycleService {
    <<service>>
    +close(grant AccessGrant, request TaskCycleClosureCreate) TaskCycleClosureData
    +retry_iaa(grant AccessGrant, request TaskIaaRetryCreate) TaskIaaRetryData
  }
  class ClosingActionRunner {
    <<service>>
    +run(action ClosingAction, write Callable, replay Callable | None) T
  }
  class RoundCompletion {
    <<service>>
    +complete_if_ready(locked LockedRun) CompletedRound | None
  }
  class RunProgressReader {
    <<service>>
    +read(task_id UUID, run_id UUID | None) RunProgress | None
  }
  class ReviewProgressReader {
    <<Protocol>>
    +counts(db AsyncSession, task_id UUID, run_id UUID, submitted int) ReviewCounts
  }
  class SubmittedAwaitReview
  class run_progress {
    <<純函式>>
    +trial_conditions(progress) tuple~ProgressCondition~
    +official_conditions(progress, iaa_status) tuple~ProgressCondition~
  }
  class round_agreement {
    <<純函式>>
    +round_agreement(output_types, result, targets) RoundAgreement
  }
  class RunProgressRepository {
    <<repository>>
    +slot_counts(task_id UUID, run_id UUID) SlotCounts
    +end_round(round_id UUID, now datetime) bool
    +close_cycle(cycle_id UUID, reason str, note str, now datetime) bool
  }
  class TaskAnnotationExclusion {
    <<model 新增>>
    +id UUID
    +assignment_id UUID
    +excluded_by_user_id UUID
    +excluded_at datetime
    +reason str
  }
  class TaskOverviewService {
    <<service 修改>>
    +get(grant AccessGrant) TaskOverviewData
  }
  create_task_cycle_closure --> TaskLifecycleService
  create_task_iaa_retry --> TaskLifecycleService
  TaskLifecycleService --> RunProgressReader
  TaskLifecycleService --> RunProgressRepository
  TaskLifecycleService --> StatusChangeWriter
  TaskLifecycleService --> IaaScheduleService
  TaskLifecycleService ..> run_progress
  ClosingActionRunner --> RoundCompletion
  ClosingActionRunner --> IaaScheduleService : dispatch
  RoundCompletion --> RunProgressReader
  RoundCompletion --> RunProgressRepository
  RoundCompletion --> StatusChangeWriter
  RoundCompletion --> IaaScheduleService : request
  RoundCompletion ..> run_progress
  RunProgressReader --> RunProgressRepository
  RunProgressReader --> ReviewProgressReader
  ReviewProgressReader <|.. SubmittedAwaitReview
  RunProgressRepository --> TaskAnnotationExclusion
  TaskOverviewService --> RunProgressReader
  TaskOverviewService ..> run_progress
  TaskOverviewService ..> round_agreement
```

## 收尾動作與完成檢查

### 介面

```python
@dataclass(frozen=True, slots=True)
class ClosingAction:
    task_id: uuid.UUID
    run_id: uuid.UUID          # 動作改的是哪一次執行
    principal: Principal
    task_role: TaskRole        # 以哪個任務角色動手
    stale: type[AppError]      # 對不上目前的執行時，呼叫端要回的錯誤

@dataclass(frozen=True, slots=True)
class LockedRun:               # 只有 ClosingActionRunner 會建立
    task_id: uuid.UUID
    run_id: uuid.UUID
    run_type: RunType
    membership_id: uuid.UUID   # 動手的那一列成員資格
    now: datetime

@dataclass(frozen=True, slots=True)
class Replayed[T]:             # 這個動作先前已經成立
    value: T

class ClosingActionRunner:
    async def run[T](
        self,
        action: ClosingAction,
        write: Callable[[LockedRun], Awaitable[T]],
        *,
        replay: Callable[[uuid.UUID], Awaitable[Replayed[T] | None]] | None = None,
    ) -> T: ...
```

`run` 擁有交易。每一步都是新的一句 SQL，所以等鎖期間別人確認的寫入都看得到。

| 順序 | 做什麼                                                                                                    | 不成立時                                                                                                              |
| ---: | :-------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------- |
|    1 | `lock_task(task_id, None, now)`                                                                           | `404`                                                                                                                 |
|    2 | 讀這個人在 `task_role` 的有效成員資格                                                                     | `explain_refusal(role=…)`：`404` 或 `403`                                                                             |
|    3 | 有給 `replay` 才做：`await replay(membership_id)`，查這個動作是不是已經成立過                             | 查到 → rollback、直接回原結果，**不寫、不檢查、不送出**；同一個識別而內容不同 → 呼叫端丟自己的衝突錯誤；查不到 → 往下 |
|    4 | 讀任務狀態與目前這一輪；`run_id` 必須是**正在進行**的那一次執行（試標中的最新回合，或正式標記中的那一次） | 丟 `action.stale`                                                                                                     |
|    5 | `await write(locked)`：呼叫端寫自己的結果                                                                 | 例外 → 整筆 rollback、原樣往上                                                                                        |
|    6 | 試標才做：`RoundCompletion.complete_if_ready(locked)`                                                     | 讀不到數字 → 例外，收尾動作也不成立                                                                                   |
|    7 | commit                                                                                                    | `is_write_conflict` → `action.stale`；其他原樣往上                                                                    |
|    8 | 有完成時：`dispatch(ticket)`，再呼叫 `after_round_completed`                                              | 只記 log，不影響已經成立的結果                                                                                        |

`replay` 一定要在第 4 步之前：讓回合結束的那一個動作，做完之後那次執行就不再是進行中，回應弄丟而重送時，先比對狀態只會得到 `stale`，拿不到 04-02 §跨回合、凍結與併發 第 7、8 條要的原結果。`replay` 只讀；確認過成員資格之後才查，所以失去資格的人拿不到。有「同內容回原結果」規則的動作（仲裁、例外收尾）**必須**給它。

第 4 步擋下「結案之後才排除」「回合結束之後才送審」這一類**新的、遲到的**動作，呼叫端不必各寫一次。

`complete_if_ready` 在第 6 步做的事，全部在同一個交易：

1. `RunProgressReader.read` → `trial_conditions`；有一列不成立就回 `None`
2. `UPDATE task_trial_round SET completed_at = :now WHERE id = :round AND completed_at IS NULL`，影響 0 列是資料不一致，丟例外
3. `StatusChangeWriter.move`：試標中 → 等待 IAA 確認，原因碼 `trial_round_completed`，操作者 `AuditActor.system()`
4. `IaaScheduleService.request(task_id, round_id, locked.membership_id)`

**觸發者**是第 2 步讀到的成員資格：審核員送出記他的審核員那一列，仲裁者也是審核員那一列，專案負責人裁定、收尾或排除記他的專案負責人那一列。同一個人有兩個角色時，記動手的那一個。

### 順序由什麼守住

| 錯法                                                       | 誰擋得住                                                                                                                         |
| :--------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------- |
| 經過 `run`，卻先檢查再寫、忘記檢查、先送出再 commit        | **做不到**：順序在 `run` 裡，檢查不公開                                                                                          |
| 自己造一個 `LockedRun`                                     | **靜態檢查**：`tests/lint/test_closing_actions.py` 規定 `LockedRun(` 只能出現在 `service/closing_actions.py`，附一個會失敗的反例 |
| 呼叫照規矩寫的 repository 方法，卻沒有鎖                   | **型別**：那個方法的第一個參數是 `LockedRun`，拿不出來 `mypy --strict` 就不過                                                    |
| 在 `write` 裡自己 commit                                   | **執行時**：`run` 在 `write` 前後比對 session 的交易是同一個，不同就丟例外；有單元測試                                           |
| 新的 repository 方法**沒有**收 `LockedRun`，整個繞過 `run` | 型別與靜態檢查都看不到。只有共用的並行測試與審查                                                                                 |
| 該給 `replay` 而沒給，或 `replay` 裡寫了東西               | 同上                                                                                                                             |

所以 `tests/support/closing.py` 的 `assert_two_last_actions_complete_once(first, second)` 是 #1258、#1259、#1229、#781 **必跑**的測試，寫進它們的移交：每一種新的收尾動作，以真的端點跑「兩個人同時做完最後兩筆，恰好轉換一次、恰好一份工作」；有 `replay` 的再跑 `assert_last_action_replays(action)`：做完最後一筆、同樣內容再送一次，得到原結果，狀態紀錄與工作都沒有多。審查另外核對新的寫入有沒有收 `LockedRun`。

本單用測試裡的收尾動作（寫入排除）驗整條路；另有一個對照測試在 PostgreSQL 上故意讓兩個人都先寫、先檢查、才鎖：兩邊檢查時都看不到對方的寫入，任務停在試標中。危險在「先檢查再鎖」，不在「先寫再鎖」：先寫後鎖沒有關係，只要檢查在鎖住之後做，後到的人就看得到先到的人已確認的寫入。這就是檢查要放在 `run` 裡、鎖住之後的原因，上面的規則不是多餘的。

```python
# #1229 之後的樣子
async def replay(membership_id: uuid.UUID) -> Replayed[ReviewData] | None:
    return await self._reviews.find_same(run_id, assignment_id, membership_id, digest)

async def write(locked: LockedRun) -> ReviewData:
    return await self._reviews.submit(locked, assignment_id, decisions)

data = await runner.run(
    ClosingAction(task_id, run_id, principal, "reviewer", ReviewStateChangedError),
    write,
    replay=replay,
)
```

### 送出失敗，或行程中斷

| 什麼時候                        | 留下什麼                                | 之後                                                                                                                      |
| :------------------------------ | :-------------------------------------- | :------------------------------------------------------------------------------------------------------------------------ |
| commit 之前任何地方中斷         | 什麼都沒有                              | 那個人再做一次                                                                                                            |
| commit 時斷線                   | 不知道有沒有成立                        | `500`；重新讀取就知道。再做一次時，已經成立的由 `replay` 回原結果；沒有給 `replay` 的動作得到 `stale`，兩種都不會寫第二次 |
| commit 之後、送出之前行程被關掉 | 等待 IAA 確認、回合待算、工作 `pending` | 沒有人會送。每日收尾把滿一小時的工作記為算失敗，負責人再重試；最久約一天。期間仍可退回草稿                                |
| 佇列連不上                      | `dispatch` 立刻把工作與回合記為算失敗   | 負責人按重試                                                                                                              |
| 佇列與資料庫都連不上            | 工作 `pending`，一行 `ERROR`            | 同第三列                                                                                                                  |
| 送出時丟沒預期的例外            | `run` 接住、只記型別                    | 同第三列。收尾動作已經成立，不得回錯誤                                                                                    |

不加「補送」的排程：#767 已選定「算失敗加人工重試」，補送會多一條路要防重複。

`after_round_completed(event)` 目前只寫一行 INFO log；事件帶任務、輪、回合。#740 在這裡接通知，它失敗也只能記錄。

## 五種數字

### 一處讀、三處用

```python
@dataclass(frozen=True, slots=True)
class RunProgress:
    unassigned: int       # 沒人接手，沒有排除，也沒有提交
    unsubmitted: int      # 有人接手，還沒提交
    submitted: int        # 已提交，沒有被排除
    pending_review: int   # 待審核的單位
    disputed: int         # 爭議中的單位
    exceptions: int       # 例外池裡待處置的項目
```

- **名額**由 `slot_counts` 一句 SQL 數完：名額 `LEFT JOIN` 排除、`LEFT JOIN` 已提交的紀錄，以 `CASE` 依 03-03 §未指派的標記作業 第 11 條的順序分類（已排除 → 已提交 → 未指派 → 還沒送出）。兩個 `JOIN` 都有唯一限制，一個名額只會有一列。
- **審核**由 `REVIEW_PROGRESS.counts(db, task_id, run_id, submitted)` 回三個數，**一定在 `slot_counts` 之後讀**。兩句之間可能有人提交：先數名額，那一筆已經算在「還沒送出」，不會轉換；倒過來會變成「沒有待審核、也全部送出」，提早轉換。有測試固定這個順序。
- **範圍**是一次執行，所以 R2 不看 R1，試標與正式標記的例外也不會相加。
- **讀不到不是 0**：一次執行一定有名額。沒有目前的執行，或一個名額都沒有時，`read` 回 `None`；條件清單把那幾列標成沒滿足、數字是 `null`，完成檢查則丟例外。資料庫錯誤原樣往上。

| 條件（`key`）        | 試標完成             | 結案                             |
| :------------------- | :------------------- | :------------------------------- |
| `assignedWork`       | `unassigned = 0`     | 沒有這一列                       |
| `submittedWork`      | `unsubmitted = 0`    | `unassigned + unsubmitted = 0`   |
| `reviewsFinalized`   | `pending_review = 0` | 同左                             |
| `disputesResolved`   | `disputed = 0`       | 同左                             |
| `exceptionsResolved` | `exceptions = 0`     | 同左                             |
| `qualityReady`       | 沒有這一列           | 這一輪沒有回合，或最新回合是算完 |

**還沒有任何一筆送出**（`submitted = 0`，而且 `unassigned + unsubmitted > 0`）時，概覽把 `reviewsFinalized` 與 `disputesResolved` 給成沒滿足、`actual` 是 `null`：審核還沒開始，寫成「已完成」會讓負責人誤會。這是 `TaskOverviewService._read` 在 `trial_conditions`、`official_conditions` 的結果上換掉的，**不寫進那兩個函式**；`ClosingActionRunner` 的完成檢查與標記完成仍照上表數 0。兩邊的結論不會不同，因為這時 `submittedWork` 或 `assignedWork` 一定沒滿足。全部被排除時（`unassigned + unsubmitted = 0`）兩列仍是 0、已滿足，否則那個回合永遠完成不了。範圍是那一次執行：正式標記不看試標送出的。

開始正式標記之前一定有回合，所以「這一輪沒有回合也算就緒」在真的流程走不到，只由條件的單元測試驗；標記完成的請求因此一律帶 `roundNo`。

每一列是 `ProgressCondition(key, met, actual)`；`qualityReady` 的 `actual` 是 `null`，原因從最新回合的計算狀態判斷。

### #1229、#781 怎麼接

`REVIEW_PROGRESS: ReviewProgressReader` 是 `service/run_progress_reader.py` 的模組層常數，寫法同 `TASK_WORKLOAD`。條件、概覽、完成檢查與結案都不必改。

| 單    | 在同一張 PR 裡要回報的                                                                                                                                                          |
| :---- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| #1229 | **每一個還沒定稿的單位**：沒有審核提交的算 `pending_review`；審核提交裡有修正、無法裁決，或通過但改過答案的，算 `disputed`。`exceptions` 仍是 0，因為還沒有人能裁定「兩者皆非」 |
| #781  | 仲裁與例外收尾之後的變化：爭議項全部解決的單位離開 `disputed`；裁定「兩者皆非」、還沒收尾的項目算 `exceptions`，它的單位仍在 `disputed`                                         |

#1229 不能只回報待審核、把爭議留給 #781：那樣有爭議的單位兩邊都不算，試標會帶著沒解決的爭議提早結束。中間那段時間有爭議的試標會停在試標中，直到 #781，這是對的結果。

實作要守的事，由共用的契約測試檢查：

- 有一個還沒解決的爭議時，`pending_review + disputed` **永遠不是 0**；兩個都是 0 代表每一個單位都已定稿
- 沒有人同時提交時，`pending_review + disputed ≤ submitted`
- 不數已排除的名額，也不數草稿
- 只讀、只有個數，不回傳是誰或哪一筆

成員管理的三個審核池（`TASK_WORKLOAD.review_pools`）與標記進度的數字，#1258、#1259、#1229、#781 也要從這裡取，不另寫查詢。

## 三個動作

### 共同的規則

| 步驟             | `createTaskCycleClosure`（`returned_to_draft`、`completed`）                 | `createTaskIaaRetry`                                         |
| :--------------- | :--------------------------------------------------------------------------- | :----------------------------------------------------------- |
| 路徑             | `POST /api/v1/tasks/{taskId}/task-cycle-closures`                            | `POST /api/v1/tasks/{taskId}/task-iaa-retries`               |
| 授權 1、2        | 登入；在這個任務沒有生效角色 `404`                                           | 同左                                                         |
| 授權 3           | `task.detail.view` 的格：標記員 `403`                                        | 同左                                                         |
| 授權 4           | `TASK_LEADER_ONLY`：不是專案負責人 `403`，**先於讀 body**                    | 同左                                                         |
| 請求             | `kind`、`cycleNo`、`roundNo`、`reason`（完成時一定是空字串）                 | `cycleNo`、`roundNo`                                         |
| 鎖               | `lock_task(task_id, 呼叫者, now)`，鎖住後再確認一次仍是專案負責人            | 同左                                                         |
| 對不對得上       | 狀態是這個動作的起點，而且目前這一輪與最新回合等於請求的兩個編號；否則 `409` | 任務最新一個**已結束**的回合就是請求指名的那一個；否則 `409` |
| 內容             | 退回：理由至多 500 字。完成：五列條件，**一次列完**。不符 `400`              | 那一回合是算失敗；否則 `409`                                 |
| 寫入             | 關閉這一輪、改狀態、一筆紀錄                                                 | 回合 → 待算、多一份工作                                      |
| commit 之後      | 沒有                                                                         | `dispatch`                                                   |
| 重送、同時按兩次 | 只有一次成立，其餘 `409`，什麼都沒寫，畫面重新讀取                           | 同左                                                         |

- 錯誤碼兩個：`TASK_LIFECYCLE_STATE_CHANGED`（`409`，也用在 `is_write_conflict`）與 `TASK_CLOSURE_INVALID`（`400`，`errors` 只有原因欄與條件的代碼，不帶個數）。被拒絕的都 rollback，連 `task.updated_at` 都不動。
- **退回只看狀態**，不看人數、不看 IAA 算到哪裡。理由去掉前後空白後存；整段空白等於沒填，存空字串。含 NUL 是 `invalid_characters`。
- **重試不看任務狀態**（主規格不變）。重試的 `membership_id` 是按下的人的專案負責人那一列。佇列連不上時動作仍算成立，回應的 `queued` 是 `false`。
- **不用重送鍵**：發布需要它，是因為重送時要認得出「已經發過的那一回合」並回原結果；這三個動作指名的輪或回合做完就不再符合，再送只會得到 `409`。

### 狀態與紀錄

```mermaid
stateDiagram-v2
  [*] --> draft
  draft --> dry_run_in_progress: 發布 R1（#1146）
  dry_run_in_progress --> waiting_iaa_confirmation: trial_round_completed（系統）
  waiting_iaa_confirmation --> dry_run_in_progress: 發布下一回合（#1146）
  waiting_iaa_confirmation --> official_run_in_progress: 開始正式標記（#1146）
  waiting_iaa_confirmation --> draft: returned_to_draft（專案負責人）
  official_run_in_progress --> completed: official_run_completed（專案負責人）
```

| 轉換     | `close_reason` | `rejection_reason` | `task.current_run_cycle_id` | 紀錄的原因碼             |
| :------- | :------------- | :----------------- | :-------------------------- | :----------------------- |
| 試標完成 | —              | —                  | 不變                        | `trial_round_completed`  |
| 退回草稿 | `rejected`     | 理由或空字串       | 改成空值                    | `returned_to_draft`      |
| 標記完成 | `completed`    | 空字串             | **保留**，概覽才讀得到數字  | `official_run_completed` |

資料庫的 `rejected` 在 API 一律寫成 `returned_to_draft`，和請求的 `kind` 同一個字。

不變的事，測試逐條驗：

- 一次轉換恰好一筆紀錄；沒有成立的動作與重試都沒有紀錄；理由不進紀錄、log 或錯誤
- 退回與完成只改 `task_run_cycle` 的三個關閉欄與 `task` 的狀態、指標、更新時間。回合、執行、快照、清單、名額、排除、作答、工作與結果的每一列都和之前相同
- 草稿一定沒有目前這一輪；其他狀態一定有。關掉的輪不再打開
- 除了上圖的六條，任何起點加任何動作都被拒絕（逐格測試）

## 並行

全部由 `lock_task` 的 `UPDATE task SET updated_at … WHERE id AND archived_at IS NULL …` 決定誰先。PostgreSQL 等的是那一列的鎖，等到之後的每一句 SQL 都看得到前一個人確認的結果（READ COMMITTED）；SQLite 等的是整個檔案的寫入鎖，最多 5 秒。等不到、死結與序列化失敗由 `is_write_conflict` 轉成 `409`。

| 同時發生                 | 後到的那一個在哪一句發現                                                                    | 結果                                                                                                           |
| :----------------------- | :------------------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------- |
| 兩位審核員做完最後兩筆   | 鎖住之後、自己寫完之後的 `slot_counts` 與 `counts`                                          | 先到的看到還差一筆，不轉換；後到的看到全部做完，轉換一次、一份工作                                             |
| 完成檢查與停用、移除成員 | 停用在先：第 2 步讀成員資格，或第 6 步數到未指派的名額                                      | 被停用的人收尾不成立；多出來的未指派擋住轉換                                                                   |
|                          | 完成在先：`release_unsubmitted` 的條件                                                      | 每個名額都已提交或排除，沒有東西可退                                                                           |
| 標記員提交與完成檢查     | 不在鎖上相遇：提交**不鎖任務**，依序是自己的 `task_membership`、名額、作答紀錄（#772 SD-2） | 見下方「提交不鎖任務為什麼安全」                                                                               |
| 退回草稿與發布           | 發布在先：退回讀到的狀態與回合                                                              | `409`                                                                                                          |
|                          | 退回在先：發布讀到的狀態是草稿、沒有目前這一輪                                              | `409`。跨輪的舊分頁由發布的 `cycleNo` 擋下                                                                     |
| 重試與重試               | `latest_ended_round`，再由 `UPDATE … WHERE iaa_computation_status = 'failed'`               | 只有一個改到 1 列；另一個 `409`                                                                                |
| 重試與背景計算、每日收尾 | 同上一句的條件                                                                              | 只有算失敗的回合能重試；過期的工作改不到新的狀態。沿用 #767 的鎖順序：重試先改回合、再新增工作，不等舊的工作列 |
| 重試與退回               | 兩個都先鎖任務                                                                              | 先後都成立；工作照常算完，結果留在舊的那一輪                                                                   |
| 標記完成與排除           | 完成在先：`run` 的第 4 步                                                                   | 排除被擋下，不會改到已經結案的分母                                                                             |
|                          | 排除在先：完成讀到的 `slot_counts`                                                          | 用排除之後的數字判斷                                                                                           |
| 兩次退回、兩次完成       | 鎖住後的狀態                                                                                | 後到的 `409`                                                                                                   |

- `task_run_cycle` 的 `UPDATE … WHERE closed_at IS NULL` 與回合的 `WHERE completed_at IS NULL` 是第二道：持有鎖時不會改到 0 列，改到就是有人繞過，丟例外。
- 鎖的順序接在既有的後面：`task` → `task_membership` → 名額 → 作答與審核 → `task_run_cycle`／`task_trial_round` → `submission`（只新增）。背景計算是 `submission` → 回合，只碰已經存在的工作，和這裡新增的那一份不會互相等待。

**提交不鎖任務為什麼安全**：還沒 commit 的提交在完成檢查眼裡就是「還沒送出」，所以那一次不會轉換。提交一定讓「還沒送出」少一筆、「待審核」多一筆，不會讓五條由不滿足變成滿足，因此提交之後也不必檢查。

| 時間 | 標記員提交最後一筆                        | 審核員做完手上最後一個單位                               |
| ---: | :---------------------------------------- | :------------------------------------------------------- |
|    1 | 鎖自己的成員列與名額，寫紀錄，還沒 commit |                                                          |
|    2 |                                           | 鎖任務、寫審核、數名額：還有 1 筆沒送出 → 不轉換，commit |
|    3 | commit → 多一個待審核                     |                                                          |
|    4 |                                           | 審完那一個單位時再檢查一次，這時才轉換                   |

- 第 3 步發生在第 2 步數名額與數審核之間時，名額那一句已經看到 1 筆沒送出，一樣不轉換（順序見 §一處讀、三處用）。
- 反過來，回合已經完成時沒有未送出的名額，也就沒有東西可以提交。排除是唯一可能搶同一個名額的：#1258 寫排除之前要先 `SELECT … FOR UPDATE` 那個名額、確認它仍未指派；提交只收受派者是自己的名額，兩個不會都成立。
- 不會死結：完成檢查只**讀**名額與作答，不拿它們的列鎖；停用成員照 `task` → 成員列 → 名額，和提交的順序一致。SQLite 只有一個寫入者，提交與收尾整筆先後執行。

### 封存草稿

`archive_draft` 把「是不是專案負責人」和寫入放在同一句。PostgreSQL 等鎖之後只重讀 `task` 那一列，`EXISTS` 仍看等鎖之前的成員資格，所以推測已被移除的人封存得了。

1. 先寫測試：`held_task` 拿著任務的鎖、同一個交易把負責人移除；封存的請求等待；放開之後必須是 `404`，任務沒有封存。SQLite 整句都在寫入鎖裡，預期原本就會過。
2. **PostgreSQL 上失敗才改**：`TaskArchiveService` 先 `lock_task`（系統管理員傳 `None`），再執行只看草稿的 `archive_draft`，`leader_user_id` 參數拿掉。不直接在 `archive_draft` 後面補讀一次：那時任務已經被自己標成封存，`explain_refusal` 會把該回 `403` 的情況說成 `404`。
3. 測試沒有失敗就只留測試，`archiving.py` 與 `listing.py` 都不改。

## 讀取

`getTaskOverview` 加欄位，不加端點。輸出類型的名稱依請求語言，所以回應多 `Vary: Accept-Language`。

整份概覽在 `read_snapshot` 裡讀（#1146）：新加的讀取都放進 `TaskOverviewService._read`，不放在 `get` 或另開交易，不然條件的個數會和狀態、回合對不上。`test_task_overview_snapshot.py` 跟著加兩種：讀到一半時有人完成試標，與讀到一半時有人退回草稿。

| 欄位                 | 內容                                                                                                                            | 給誰                          |
| :------------------- | :------------------------------------------------------------------------------------------------------------------------------ | :---------------------------- |
| `progress`           | 試標中與正式標記中的條件清單：`canComplete` 與每列的 `key`、`met`、`actual`；其他狀態是 `null`                                  | 只給專案負責人，其他人 `null` |
| `cycles[]`           | 每一輪的編號、關閉時間、`closeReason`、退回原因                                                                                 | 專案負責人、審核員            |
| `rounds[].agreement` | 每種輸出類型一筆：依請求語言的名稱、數值、標準差、門檻、`status`、達不達標；加上達標數、有門檻的型別數與結果。還沒算完是 `null` | 專案負責人、審核員            |

- 等待 IAA 確認的條件仍在 #1146 的 `publications`，「兩個動作都需要」的列由前端從兩份裡相同的 `key` 取，不多給一份。
- `canComplete` 在試標中只表示條件都成立，畫面上沒有按鈕；讀取概覽時**不會**觸發轉換。
- 退回原因每次都給；「表上有兩輪以上才顯示」是畫面的規則，兩種角色本來就都讀得到。
- **達標**：`round_agreement(output_types, result, targets)`，輸出類型依那一輪凍結的設定排序，門檻取自回合的快照。

| 項目                   | 規則                                                                                                                                                                                                                 |
| :--------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 一種輸出類型           | 有數值也有門檻才有達不達標：`value >= threshold`，比原始數值、不先四捨五入                                                                                                                                           |
| `status`               | 發布時留存的指標是空的（沒有自動指標）：`not_measured`；有指標、有數值：`computed`；有指標、沒有數值或結果裡沒有這一種：`uncomputable`                                                                               |
| 達標數／有門檻的型別數 | 無法計算的不算達標、仍算在分母；沒有門檻的都不算                                                                                                                                                                     |
| 回合的結果             | 分母大於 0 而且全部達標：`passed`；任一種有數值而低於門檻：`failed`；其餘 `undetermined`                                                                                                                             |
| 標準差                 | 結果裡有 `std` 就照給，沒有就 `null`；由 #784 寫入                                                                                                                                                                   |
| 快照裡沒有這種輸出類型 | **丟例外**（`LookupError`，讀取是 `500`）。發布一定替每一種寫一筆，沒有就是資料壞了；不得當成沒有門檻、寫成「無法判定」。鍵在、值是空的才是「沒有指標」或「沒有門檻」。測試與 e2e 的準備方式因此要寫真的輸出類型的鍵 |

05-02 之後要的徽章、逐型門檻與結果都呼叫這個函式。它不讀資料庫，跨模組的公開函式等 05-02 的單需要時再加。

- **SQL 句數固定**，和回合數、名額數無關。以下只數讀資料表的句子，快照自己開交易的句子不算：進行中的狀態 5 句（任務、目前這一輪、資料集、名額合計、回合），等待 IAA 確認 6 句，和 #1146 相同。每一輪的關閉資訊隨回合那一句一起讀。審核有真的資料之後多一句。測試鎖住每個狀態的句數。

### 主規格 `iaa-calculation` 要改的地方

| 在哪裡                                                     | 改成                                                                                                                                             |
| :--------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------- |
| Requirement「標記員取不到計算狀態與結果」                  | 概覽除了計算狀態也給數值、門檻與結果，仍然只給專案負責人與審核員；失敗代碼、演算法識別與工作仍不給任何角色                                       |
| Scenario「介面描述裡只有回合列帶計算狀態」（#1146 改名後） | 名稱含 `iaa` 的**恰好**是 `iaaStatus`（#1146）與重試端點的路徑、操作識別、schema；名單寫死，多一個就失敗。`iaaComputed` 是值，不是名稱，不算在內 |
| Scenario「以標記員身分到不了計算狀態與結果」               | 加：標記員呼叫重試 `403`、非成員 `404`，工作數不變                                                                                               |

## 任務設定驅動與答案隔離

- **Hard Rule 5**：完成檢查與結案只看有沒有提交、有沒有定稿，不讀輸出類型。達標只看快照裡的門檻是不是空值。測試用平台名單沒有的 `probe_output` 走完一次完成檢查、排入與達標判定。
- **Hard Rule 6**：

| 標記員到得了的地方            | 看得到          | 看不到，由哪裡保證                          |
| :---------------------------- | :-------------- | :------------------------------------------ |
| 任務列表                      | 五個狀態之一    | 剩餘數、IAA、退回原因：那個端點沒有這些欄位 |
| 概覽與兩個新端點              | `403`，沒有內容 | 第 3 步就拒絕，比讀 body、讀條件都早        |
| 自己送出作答的回應（#779）    | 只有自己那一筆  | 提交不是收尾動作，不經過 `run`              |
| 收尾動作的回應（#1229、#781） | 不適用          | `run` 只回 `write` 的值，不說有沒有觸發完成 |

`slot_counts` 只讀紀錄的狀態，不選 `answer_payload`；沒有任何一句碰 `dataset_item_private`。log 與事件只有任務、輪、回合的識別碼。

## 關鍵情境

共同的前段：沒登入 `401`；沒有任務角色 `404`；標記員 `403`；不是專案負責人 `403`。以下從通過授權畫起。

### Scenario: 試標五條都滿足才自動轉

```mermaid
sequenceDiagram
  participant C as 收尾動作的 service
  participant R as ClosingActionRunner
  participant P as RoundCompletion
  participant DB
  participant Q as 佇列 scoring
  C->>R: run(action, write, replay)
  R->>DB: 鎖住任務；讀成員資格
  opt 呼叫端給了 replay，而且查到已經成立
    R->>DB: ROLLBACK
    R-->>C: 原結果（不寫、不檢查、不送出）
  end
  R->>DB: 讀狀態、目前這一輪；不符就丟 stale
  R->>C: write(locked)
  C->>DB: 寫自己的結果
  C-->>R: value
  R->>P: complete_if_ready(locked)
  P->>DB: slot_counts、counts
  alt 還有一條沒滿足
    P-->>R: None
    R->>DB: COMMIT（只有收尾動作）
  else 五條都滿足
    P->>DB: 回合的完成時間、狀態、一筆紀錄、一份工作
    R->>DB: COMMIT（全部一起）
    R->>Q: dispatch(ticket)
  end
  R-->>C: value
```

### Scenario: 未指派的試標作業擋住自動轉換

```mermaid
sequenceDiagram
  participant R as ClosingActionRunner
  participant P as RoundCompletion
  participant DB
  R->>P: complete_if_ready(locked)
  P->>DB: slot_counts → unassigned = 1，其餘 0
  P-->>R: None
  R->>DB: COMMIT；任務仍是試標中，沒有狀態紀錄，沒有工作
```

### Scenario: 退回草稿不刪任何既有紀錄

```mermaid
sequenceDiagram
  participant Client
  participant Router as create_task_cycle_closure
  participant S as TaskLifecycleService
  participant DB
  Client->>Router: POST …/task-cycle-closures（returned_to_draft、cycleNo=1、roundNo=2、reason）
  Router->>S: close(grant, request)
  S->>DB: 鎖住任務，再確認仍是專案負責人
  S->>DB: 讀狀態、目前這一輪、最新回合
  alt 狀態、輪或回合不符
    S->>DB: ROLLBACK
    S-->>Client: 409 TASK_LIFECYCLE_STATE_CHANGED
  else 理由太長或有不能保存的字元
    S->>DB: ROLLBACK
    S-->>Client: 400 TASK_CLOSURE_INVALID
  else 相符
    S->>DB: UPDATE task_run_cycle（關閉時間、rejected、理由）
    S->>DB: UPDATE task（草稿、目前這一輪改成空值）、一筆紀錄、COMMIT
    S-->>Client: 201
  end
```

### Scenario: 算失敗可以重試

```mermaid
sequenceDiagram
  participant Client
  participant Router as create_task_iaa_retry
  participant S as TaskLifecycleService
  participant I as IaaScheduleService
  participant DB
  participant Q as 佇列 scoring
  Client->>Router: POST …/task-iaa-retries（cycleNo、roundNo）
  Router->>S: retry_iaa(grant, request)
  S->>DB: 鎖住任務；讀最新一個已結束的回合
  alt 不是指名的那一個，或已經不是算失敗（retry 回 None）
    S->>DB: ROLLBACK
    S-->>Client: 409 TASK_LIFECYCLE_STATE_CHANGED
  else 成立
    S->>I: retry(task_id, membership_id)
    I->>DB: 回合 failed → pending（條件式 UPDATE）、新增一份工作
    S->>DB: COMMIT
    S->>I: dispatch(ticket)
    I->>Q: 只有工作的識別碼
    S-->>Client: 201（queued；佇列連不上時是 false）
  end
```

### Scenario: 結案五條都滿足才完成

```mermaid
sequenceDiagram
  participant Client
  participant Router as create_task_cycle_closure
  participant S as TaskLifecycleService
  participant P as RunProgressReader
  participant DB
  Client->>Router: POST …/task-cycle-closures（completed、cycleNo、roundNo、reason 是空字串）
  Router->>S: close(grant, request)
  S->>DB: 鎖住任務；狀態是正式標記中，輪與回合相符
  S->>P: read(task_id, 正式標記的執行)
  P->>DB: slot_counts、counts
  S->>S: official_conditions(progress, 最新回合的計算狀態)
  alt 有條件沒滿足
    S->>DB: ROLLBACK
    S-->>Client: 400 TASK_CLOSURE_INVALID（每一條一項）
  else 五條都滿足
    S->>DB: 關閉這一輪（completed）、狀態、一筆紀錄、COMMIT
    S-->>Client: 201
  end
```

「結案被擋要逐項列原因」「品質指標還在算就擋下結案」走上圖的第一個分支。

### Scenario: 下一步卡片列出條件

```mermaid
sequenceDiagram
  participant Client
  participant Router as get_task_overview
  participant S as TaskOverviewService
  participant DB
  Client->>Router: GET …/task-overview
  Router->>S: get(grant)
  S->>DB: 任務、目前這一輪、資料集、全部回合（含每一輪的關閉資訊、結果與門檻）
  opt 專案負責人，而且試標中或正式標記中
    S->>DB: slot_counts、counts
    S->>S: trial_conditions 或 official_conditions
  end
  S->>S: 每個算完的回合 round_agreement
  S-->>Client: 200（審核員的 progress、publications 是 null）
```

## 測試資料

| 準備方式                             | 處理                                                                                                      |
| :----------------------------------- | :-------------------------------------------------------------------------------------------------------- |
| `close-cycle`（`closeCycle`）        | **拿掉**，改成呼叫 `createTaskCycleClosure`                                                               |
| `finish-round`（`finishRound`）      | **留著**到 #781：還沒有收尾動作的端點。改成寫真的輸出類型的鍵，並接受每種輸出類型的數值，才驗得到達標     |
| `set-pool`、`add-members` 等其餘指令 | 不動                                                                                                      |
| 新增 `submit-work --count`           | 把目前這一次執行的前幾個名額寫成已提交，用來看剩餘數與待審核                                              |
| 新增 `exclude-work`                  | 把還沒提交的名額寫成已排除。全部排除的正式標記，五條都由**真的資料**成立，瀏覽器才按得到「標記完成」      |
| 後端 `tests/support/trial_rounds.py` | `add_trial_round` 補寫名額與快照裡每一種輸出類型的鍵；`close_current_cycle` 改走 service                  |
| 審核、爭議、例外的個數               | 後端測試以建構子傳入固定數字的 `ReviewProgressReader`。**不加環境變數開關**，正式程式沒有任何路徑換得掉它 |

**準備指令不能在測試以外執行**，三道：

1. 它們只在 `e2e/`。後端映像檔只複製 `app`、`alembic` 與三個設定檔；`app/` 裡沒有這些指令，也沒有對應的端點
2. `task_db.py` 啟動時檢查，有 `DATABASE_URL`，或 SQLite 檔不在 `e2e/test-results/` 底下時，什麼都不做就結束
3. `e2e/static/e2e-static-checks.test.mjs` 驗第 2 項的兩種拒絕，並驗 `backend/app/` 沒有出現 `task_db`

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`

| 節                                        | 異動 | 摘要                                                                |
| :---------------------------------------- | :--- | :------------------------------------------------------------------ |
| §03-03 任務狀態、完成條件與結案（規劃中） | 新增 | 收尾動作的順序與規則、五種數字、分層表、類別圖、自動轉換的 Sequence |
| §模組一覽                                 | 修改 | 兩個端點（規劃中）                                                  |
| §`core/` 各模組                           | 修改 | `task.status_changed` 的三個原因碼（規劃中）                        |
| §決策紀錄                                 | 新增 | 一列，標為規劃                                                      |

`error-codes.mdx` 與 `endpoint-authorization.mdx` 的異動寫在 `api-contract.md`。

## 資料模型異動

- 字典：`docs/diagrams/architecture/data-table-dictionary.mdx`
- ER：`docs/diagrams/architecture/database-schema.er.json`

| 表                          | 異動           | 欄位／索引                                                                                                                                                                                                                                                                        | 波及的表                                                  | Alembic migration 可逆                                                                                                                                               | SQLite 與 PostgreSQL 的差異                                                           |
| :-------------------------- | :------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------ |
| `task_annotation_exclusion` | 新增           | 五欄照字典：`id`、`assignment_id`、`excluded_by_user_id`、`excluded_at`、`reason`。唯一 `uq_task_annotation_exclusion_assignment_id`；FK `fk_task_annotation_exclusion_assignment`、`fk_task_annotation_exclusion_excluded_by_user_id_users`，都是 RESTRICT；CHECK `reason <> ''` | `task_annotation_assignment`、`users`（被參照，結構不變） | 可以，接在 `e2c94b7d10a6` 之後。upgrade 只建一張空表；downgrade 刪掉它。#1258 開始寫入之後，downgrade 會遺失排除證據，被排除的名額會變回未指派，所以有資料時不要降版 | 同一句 `CREATE TABLE`，不重建既有的表。只有時間與 UUID 的儲存型別不同，由既有型別處理 |
| `task_run_cycle`            | 語意，不改結構 | `rejection_reason` 至多 500 字，由應用層擋                                                                                                                                                                                                                                        | 無                                                        | 不需要                                                                                                                                                               | 無                                                                                    |
| `task_trial_iaa_result`     | 語意，不改結構 | `result_payload` 規劃多一個 `per_output[].std`，由 #784 寫入                                                                                                                                                                                                                      | 無                                                        | 不需要                                                                                                                                                               | 無                                                                                    |

**#1258 要的都裝得下**：排除者、時間與原因是欄位；階段、回合、樣本由名額推得，名額的識別碼永遠不變，所以不另存副本；一個名額一筆由唯一限制擋；「不可撤回」由沒有刪除的程式路徑保證。「未指派」清單的來源成員與原因屬於名額退回的那一刻，不是排除，見 O3。

欄位數、單欄 FK 數與表數都不變，因為字典原本就收了這張表；已落地的表數等 migration 落地後再改。

## 給使用者的介面說明

`app/core/` 只在 `audit_registry.py` 多三個字串，不加函式。

| 項目           | `task.status_changed` 的原因碼                                                   |
| :------------- | :------------------------------------------------------------------------------- |
| 例外歸哪一類   | `AuditEntryError`：程式寫了沒登錄的代碼，伺服器故障 `500`；沒有呼叫端的 callback |
| 同步或 async   | 同步、不做 I/O，只把一列加進 session                                             |
| 失敗後誰負責   | 呼叫端 rollback；不重試                                                          |
| 生命週期與邊界 | 登錄表唯讀；紀錄活在呼叫端的交易裡                                               |
| 下一個呼叫者   | 沒有新的轉換了，六個都登錄完                                                     |

`ClosingActionRunner` 不在 `core`，但 #1258、#1259、#1229、#781 都會用，同樣寫明：

| 項目           | `ClosingActionRunner.run`                                                                                                                                                                     |
| :------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 例外歸哪一類   | `404`、`403` 與 `action.stale` 是使用者可以修正的拒絕。`write` 與 `replay` 丟的例外原樣往上，歸哪一類由呼叫端的錯誤型別決定。讀不到數字、改到 0 列、`write` 裡自己 commit 都是程式錯誤，`500` |
| 同步或 async   | async，會等任務的鎖。`write` 與 `replay` 不得做網路呼叫，`replay` 不得寫入。行程內執行背景工作時（本機、e2e），最後一步會等到算完                                                             |
| 失敗後誰負責   | commit 之前由 `run` rollback，呼叫端不必清理。commit 之後的失敗由 #767 的收尾與人工重試處理                                                                                                   |
| 生命週期與邊界 | 一個請求一個 runner，用請求的 session；`LockedRun` 只在 `write` 執行期間有效，不得保存或傳到別的 session。worker 不能用                                                                       |
| 下一個呼叫者   | #1229 送出審核；#1258 排除作業；之後 #781 仲裁與例外收尾、#1259 負責人裁定                                                                                                                    |

## 權限檢查點

| 動作             | 第 2、3 步                                       | 第 4 步與之後                                                                                |
| :--------------- | :----------------------------------------------- | :------------------------------------------------------------------------------------------- |
| 退回、完成、重試 | `task.detail.view`：不是成員 `404`；標記員 `403` | `TASK_LEADER_ONLY` `403`，先於讀 body；`lock_task` 再確認一次                                |
| 概覽             | `task.detail.view`                               | 不是專案負責人時 `progress`、`publications` 是 `null`，由 service 依 `grant.task_roles` 決定 |
| 收尾動作         | 由 #1258、#1259、#1229、#781 的端點檢查          | `run` 在鎖住之後再確認一次動手的角色仍有效                                                   |
| 自動轉換         | 沒有人按，不檢查                                 | 紀錄的操作者是系統                                                                           |

沒有超出 PRD §權限矩陣「03 任務詳情」：專案負責人 `R/E`、審核員 `R`、標記員 `—`。`task.lifecycle.manage` 仍未啟用，併入 #781。

負向測試（真的路由、兩種資料庫）：標記員、審核員、兼任標記員的審核員、沒有角色的人、已停用的負責人、系統管理員，各打兩個端點，另加「等鎖時被移除的負責人」；都要沒有任何一列改變，而且標記員的 `403` 在條件有沒有滿足時完全相同。

## 技術待決問題

四題都由主 session 於 2026-12-22 定案。

| #   | 問題                                                                                              | 建議                                                                                                                                                                                                             | 狀態       |
| :-- | :------------------------------------------------------------------------------------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------- |
| O1  | 只比 `latestRoundNo` 時，停在第一輪 R1 的舊分頁會和第二輪的 R1 對上                               | `createTaskPublication` 加必填、可空的 `cycleNo`，本單連同前端與 #1146 的測試一起改；不符回既有的 `409 TASK_PUBLICATION_STATE_CHANGED`                                                                           | 已定       |
| O2  | 進了例外池的單位仍是「爭議中」，「爭議都已仲裁」要不要也顯示沒滿足                                | 照 03-03 的字面，數「爭議中」的單位，所以兩列同時沒滿足。不影響能不能轉換；#781 接真實資料時確認                                                                                                                 | 已定       |
| O3  | 「未指派」清單要顯示來源成員與原因（03-03 §未指派的標記作業 第 2 條），但名額退回時受派者改成空值 | 移交 #1258。**在那之前遺失的**：每一筆退回的名額原本是誰的、因為停用還是移除。從沒存過草稿的名額完全追不回來；存過草稿的，仍可從已放棄的紀錄看出作者與時間，看不出原因。#1258 之前退回的名額，清單只能寫「未知」 | 移交 #1258 |
| O4  | 重試成立而佇列連不上時怎麼回                                                                      | 仍是成功，`queued: false`；回合又是算失敗，失敗的工作留有紀錄                                                                                                                                                    | 已定       |
