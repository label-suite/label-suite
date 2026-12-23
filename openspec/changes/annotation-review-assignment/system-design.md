# System Design

本文件是 change `annotation-review-assignment`（issue #1327）的後端設計，脈絡基準是同目錄的 `system-analysis.md`，用詞也照它。它的第 2 到 5 題照建議；第 1 題（平台帳號被停用的審核員）還在問，本文**先照 (b)**，(a) 會改什麼寫在[§待決](#待決)。這是預先規劃，還沒有程式。

沒有畫面，也沒有新的端點。本單接在 #774 與 #1317 之後；它們實作後改了名稱就跟著改。

## 決定

| #   | 決定                                                                                                                                                       | 沒選的做法                               | 這樣做的代價                                                                                                              |
| :-- | :--------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------- | :------------------------------------------------------------------------------------------------------------------------ |
| R1  | 一個審核單位**一列** `annotation_review_unit`，第一次送出時新增；指派、送出過幾次審核、有沒有定稿都在這一列。它取代字典裡的 `annotation_review_submission` | 在名額上加欄位；或指派與提交各一張表     | 名額要重建整張表（SQLite 加不了複合外鍵），鎖也會混在一起。兩張表則每次問狀態都要合起來看。代價是字典的一張表改名、換意思 |
| R2  | 所有會動的時機都做**同一件事**：`distribute`，把這一次執行裡沒有人接手的單位全部分出去                                                                     | 送出、停用、加入各寫一套                 | 每次送出多查一次「還有沒有別的沒人接手」。換到漏掉的下一次就補上                                                          |
| R3  | 分派時鎖**那一次執行**（`task_run` 一列），而且是交易裡最後拿的鎖                                                                                          | 鎖任務；不鎖、靠重試；鎖每位審核員       | 同一個任務的送出在最後幾毫秒排隊，別的任務不受影響。見[§同時發生](#同時發生)                                              |
| R4  | 鎖**成員資格**的列鎖一律用 `FOR NO KEY UPDATE`，包含 #1317 鎖自己其他角色的那一步；`task_run` 也用這一種                                                   | `FOR UPDATE`                             | 要改 #1317 一個字。不改會死結，見同一節                                                                                   |
| R5  | 定稿記成 `settled_at`，**在造成它的那個動作裡寫一次**；狀態由這一列推出來，全平台只有一段運算式                                                            | 每次從決策、票與收尾重新算；或另存狀態欄 | 「存」了一個判斷的結果，靠契約測試守住它和證據一致。換到二十萬筆能直接篩，#781 接上時讀的一方都不必改                     |
| R6  | 審核的修訂與決策草稿的表在本單建；**逐輸出決策 `annotation_review_decision` 不建**                                                                         | 六張都建；或只建單位一張                 | 逐輸出的決策要從最新一份修訂讀。它本來就只是那一份的投影，現在沒有人需要在資料庫裡篩它                                    |
| R7  | 上線前的單位由**遷移**補分，不留一個只跑一次的程式                                                                                                         | 開機時跑；每日工作                       | 遷移裡有一小段分法。那時每個人手上都是 0，所以就是照名冊輪流，不必抄 `distribute`                                         |

## 分層與類別

都在 `backend/app/modules/task/`。

| 層         | 檔案                                                                | 狀態 | 做什麼                                                                                                                                   |
| :--------- | :------------------------------------------------------------------ | :--- | :--------------------------------------------------------------------------------------------------------------------------------------- |
| 純函式     | `review_distribution.py`                                            | 新增 | `distribute`：誰最少、同一筆給同一位；標記階段對到粒度的一張表                                                                           |
| Service    | `service/review_assignment.py`                                      | 新增 | `ReviewAssignment`：單位成立、有人可以分派了；`ReviewerWorkRelease`：交接處理器；`after_reviews_assigned`：#740 的接點，現在只記一行 log |
| Service    | `service/review_progress.py`                                        | 新增 | `RecordedReviews`：`REVIEW_PROGRESS` 的真的實作                                                                                          |
| Service    | `service/review_facts.py`                                           | 新增 | 給後面的單的讀取，見 `api-contract.md`                                                                                                   |
| Repository | `repository/review_units.py`                                        | 新增 | 單位的查詢與寫入；狀態的運算式 `unit_state`；列舉 `review_units`                                                                         |
| Repository | `repository/review_drafts.py`                                       | 新增 | 只有 `invalidate`；讀寫由 #1228 加在這裡                                                                                                 |
| Repository | `repository/rosters.py`                                             | 修改 | `append`：排到名冊最後；`assignable`：可分派的人                                                                                         |
| Service    | `service/member_lapse.py`                                           | 修改 | 登錄 `ReviewerWorkRelease`                                                                                                               |
| Service    | `service/members.py`、`service/member_invitations.py`               | 修改 | 加入、啟用、接受邀請之後呼叫 `reviewer_available`，在同一個交易裡、commit 之前                                                           |
| Service    | `service/annotation_writes.py`（#1317）                             | 修改 | 第一次送出多一步；第 5a 步的鎖改弱                                                                                                       |
| Service    | `service/workload.py`                                               | 修改 | 待審、已完成、未指派三個數換成真的                                                                                                       |
| Service    | `service/run_progress_reader.py`                                    | 修改 | `REVIEW_PROGRESS` 指向 `RecordedReviews`，刪掉 `SubmittedAwaitReview`                                                                    |
| Service    | `service/history_reader.py`（#774）                                 | 修改 | `REVIEW_STANDINGS` 接上 `reviews` 那一項                                                                                                 |
| Models     | `models/review_units.py`、`review_drafts.py`、`review_revisions.py` | 新增 | 三張表                                                                                                                                   |

**沿用**：`MEMBERSHIP_LAPSE_HANDLERS`、`lock_task`、`running_run`、`member_directory.accounts`（平台帳號是不是啟用中，`task` → `account` 已有的那一條）、#774 的觸發器寫法與 `triggers_lifted`。**搜過**：`main` 沒有任何讀寫審核資料的程式；`TASK_WORKLOAD`、`REVIEW_PROGRESS` 是為這一刻留的接點。`app/core/` 不改，不加 `ignore_imports`。

```mermaid
classDiagram
  direction LR
  class ReviewAssignment {
    <<service，新增>>
    +unit_submitted(task_id UUID, run RunningRun, assignment_id UUID) tuple~UUID~
    +reviewer_available(task_id UUID, membership_id UUID, *, joined bool) tuple~UUID~
    +hand_over(task_id UUID, membership_id UUID, at datetime) tuple~UUID~
  }
  class ReviewerWorkRelease {
    <<service，MembershipLapseHandler>>
    +release(db AsyncSession, lapse MembershipLapse) None
  }
  class review_distribution {
    <<純函式，新增>>
    +distribute(waiting Sequence~WaitingUnit~, reviewers Sequence~UUID~, load Mapping~UUID, int~, holders Mapping~UUID, UUID~, *, by Granularity) Mapping~UUID, UUID~
  }
  class RecordedReviews {
    <<service，ReviewProgressReader>>
    +counts(db, task_id UUID, run_id UUID, submitted int) ReviewCounts
  }
  class ReviewUnitRepository {
    <<repository，新增>>
    +lock_run(run_id UUID) None
    +add(task_id UUID, run_id UUID, assignment_id UUID) None
    +waiting(run_id UUID) list~WaitingUnit~
    +pending_load(run_id UUID, *, by Granularity) dict~UUID, int~
    +item_holders(run_id UUID, item_ids Collection~UUID~) list~ItemHolder~
    +assign(reviewer UUID, assignment_ids Sequence~UUID~) None
    +release(run_id UUID, membership_id UUID) list~UUID~
    +state_counts(run_id UUID) UnitStateCounts
    +loads(task_id UUID, membership_ids Collection~UUID~) dict~UUID, ReviewLoad~
    +unassigned_count(task_id UUID) int
  }
  class unit_state {
    <<repository 模組層函式>>
    +unit_state(assignment_id ColumnElement~UUID~) ColumnElement~str~
  }
  class ReviewDraftRepository {
    <<repository，新增>>
    +invalidate(membership_id UUID, assignment_ids Sequence~UUID~, at datetime) None
  }
  class ReviewRosterRepository {
    <<repository，修改>>
    +append(task_id UUID, membership_id UUID) None
    +assignable(task_id UUID) list~RosterRow~
  }
  class AnnotationReviewUnit {
    <<model>>
    +assignment_id UUID
    +task_id UUID
    +run_id UUID
    +reviewer_membership_id UUID | None
    +review_version int
    +reviewed_at datetime | None
    +settled_at datetime | None
  }
  class AnnotationReviewDraft {
    <<model>>
    +id UUID
    +task_id UUID
    +run_id UUID
    +assignment_id UUID
    +reviewer_membership_id UUID
    +answer_version int
    +decision_payload dict
    +version int
    +updated_at datetime
    +invalidated_at datetime | None
  }
  class AnnotationReviewRevision {
    <<model>>
    +id UUID
    +assignment_id UUID
    +version int
    +answer_version int
    +decision_payload dict
    +submitted_at datetime
  }
  ReviewerWorkRelease --> ReviewAssignment
  ReviewAssignment ..> review_distribution
  ReviewAssignment --> ReviewUnitRepository
  ReviewAssignment --> ReviewDraftRepository
  ReviewAssignment --> ReviewRosterRepository
  RecordedReviews --> ReviewUnitRepository
  ReviewUnitRepository --> AnnotationReviewUnit
  unit_state ..> AnnotationReviewUnit
  ReviewDraftRepository --> AnnotationReviewDraft
```

`AnnotationReviewRevision` 在本單沒有人讀寫，由 #1229 接。

## 資料

### `annotation_review_unit`

| 欄位                     | 說明                                                           |
| :----------------------- | :------------------------------------------------------------- |
| `assignment_id`          | 主鍵，也就是那個名額：**一個單位至多一列**由它擋住             |
| `task_id`、`run_id`      | 和 `assignment_id` 一起是指向名額的複合外鍵                    |
| `reviewer_membership_id` | 歸誰；空的就是沒有人接手。複合外鍵，只能是同一個任務的成員資格 |
| `review_version`         | 送出過幾次審核；0 是還沒有。改判加一                           |
| `reviewed_at`            | 最近一次送出審核的時間；0 次時是空的                           |
| `settled_at`             | 定稿的時間；空的就是還沒定稿                                   |

資料庫擋的三件事：送出過審核就一定有審核員；`review_version` 是 0 恰好在 `reviewed_at` 是空的時候；定稿的一定送出過審核。

**有這一列就是單位成立**：只有第一次送出會新增；草稿、作廢的紀錄、被排除的名額都沒有。那一筆已經送出的名額不能再排除，所以也不必再看排除。

### 狀態只有一段運算式

| 狀態               | 條件                                   |
| :----------------- | :------------------------------------- |
| 不成立             | 沒有這一列                             |
| 待審 `pending`     | `review_version = 0`，有沒有人接手都算 |
| 爭議中 `disputed`  | 送出過審核，`settled_at` 是空的        |
| 已定稿 `finalized` | `settled_at` 有值                      |

`unit_state(assignment_id)` 回一段 SQL 運算式（以主鍵查這一列的子查詢），任何讀名額的查詢都能拿來選、篩、分組；不收「是誰在問」。它就是 #1258 規劃在 `REVIEW_PROGRESS` 上的 `unit_state`；先做完的那一張把它放上 Protocol，後做的接同一個。Python 端的合計用同一段條件，不另寫。

**誰寫 `settled_at`**：

| 什麼時候                                                 | 哪張單      |
| :------------------------------------------------------- | :---------- |
| 審核送出，每一項都是通過而且沒有改過答案（含改判成這樣） | #1229       |
| 最後一個爭議項被仲裁、裁定或收尾解決                     | #781、#1259 |

只寫一次，之後不清空；要在寫入證據的同一個交易裡，並且只能經 `ReviewUnitRepository`。本單不寫它，以準備資料驗讀的那一邊。

### 決策草稿與修訂

- **草稿** `annotation_review_draft`：照字典，多 `answer_version`，他看的是哪一版答案（`annotation_record.version`）。`version` 是草稿自己的版本。哪幾項改過修正內容放在 `decision_payload`，形狀由 #1228 定。失效的留著，但沒有讀取的路。
- **修訂** `annotation_review_submission_revision`：每次送出一份，多 `answer_version`。「通過但改過答案」記在 `decision_payload` 裡每一項的 `answer_changed`，送出那一刻比對一次；形狀由 #1229 定。**兩種資料庫都以觸發器擋修改與刪除**，寫法同 #774。
- **逐輸出決策**：不建。#1229 之後真的需要在資料庫裡篩決策時再加。

## 指派

### 誰可以分派

`assignable(task_id)`：名冊上、不是仲裁者、成員資格啟用中，照 `sort_order`；再由 service 濾掉**平台帳號**停用或刪除的人（第 1 題 (b)）。每次分派都重讀。

### `distribute`

鎖住那一次執行之後：

1. 可分派的人。沒有就結束，單位留著沒有人接手
2. 沒有人接手的單位，照清單順序、同一筆照名額順序。沒有就結束
3. 每個人手上的待審：正式標記數單位，試標數資料筆。標記階段對到粒度只有 `review_distribution.py` 一張表，沒有別的分支
4. 一個一個分：待審最少的；一樣多照名冊順序；分了就加一
5. 照審核員分批更新，每批 500 個

試標以**資料筆**為單位分，同一筆沒有人接手的單位全部給同一位，依序看：

| 順序 | 給誰                                 |
| ---: | :----------------------------------- |
|    1 | 手上還有這一筆待審的人，而且仍可分派 |
|    2 | 最後送出這一筆審核的人，而且仍可分派 |
|    3 | 待審最少的人                         |

第 1、2 種只有手上原本沒有這一筆時才讓他的待審加一。

### 每一個時機

| 時機                                 | 做什麼                                                                        | 在哪裡                            |
| :----------------------------------- | :---------------------------------------------------------------------------- | :-------------------------------- |
| 第一次送出                           | `unit_submitted`：鎖執行、新增那一列、`distribute`                            | #1317 第 13 步之後、commit 之前   |
| 改過再送、存草稿、同內容重送         | 不呼叫                                                                        | —                                 |
| 停用、移除審核員                     | `hand_over`：鎖執行；他待審的改成沒有人接手；那些單位的草稿失效；`distribute` | 交接處理器，成員異動的交易裡      |
| 重新啟用審核員                       | `distribute`。原本是仲裁者時他不在可分派的人裡，自然不接手                    | `TaskMemberService.set_status`    |
| 加入審核員、接受邀請，任務已離開草稿 | 排到名冊最後、不是仲裁者，再 `distribute`                                     | `TaskMemberService.add`、`accept` |
| 同上，任務是草稿                     | 不做任何事                                                                    | 同上                              |
| 停用、移除、啟用標記員或專案負責人   | 不做任何事                                                                    | —                                 |
| 退回草稿、開下一回合、開始正式標記   | 不做任何事：舊執行的單位不再有人動，新的執行從 0 開始                         | —                                 |
| 排除一筆標記作業                     | 不做任何事                                                                    | —                                 |

- 要分的永遠是**正在進行的那一次執行**（`running_run`）。沒有執行在進行時，加入的人只排進名冊。
- 一位審核員送出過審核的單位不會被 `hand_over` 動到：條件是 `review_version = 0`。
- 不寫歷程，也不寫稽核。

## 同時發生

### 鎖的順序

既有的順序後面接兩層，可以跳過、不可以倒過來：

`task` → `task_membership` → 名額 → `annotation_record` 與歷程 → **`task_run`** → **審核單位、草稿**

拿到 `task_run` 的鎖之後，不再去等任何人的 `task`、成員資格或名額，所以它不會是死結的一環。

| 誰                     | 拿哪些                                                    |
| :--------------------- | :-------------------------------------------------------- |
| 第一次送出             | 自己的成員資格 → 自己的名額、紀錄、歷程 → 執行 → 單位     |
| 停用、移除、啟用、加入 | 任務 → 那一列成員資格 → 執行 → 單位、草稿                 |
| 送出審核（#1229）      | 任務 → 自己的成員資格 → 名額 → 單位。不必鎖執行：它不分派 |
| 存決策草稿（#1228）    | 自己的成員資格 → 單位 → 草稿                              |

**為什麼要用弱的鎖（R4）**：把單位指給審核員乙時，外鍵會在乙的成員資格上拿 `FOR KEY SHARE`。#1317 第 5a 步現在規劃的是 `FOR UPDATE`，兩者互斥。乙自己也是標記員、剛好同時送出時：乙拿著自己的審核員那一列在等執行的鎖，另一個人拿著執行的鎖在等乙那一列，就死結了。`FOR NO KEY UPDATE`（SQLAlchemy 的 `with_for_update(key_share=True)`）和 `KEY SHARE` 不互斥，而對 #1317 要擋的「同時停用」仍然有效，因為停用是一般的 `UPDATE`。`lock_member` 同理。名額的鎖不必改：分派只改單位的審核員那一欄，不會檢查別人名額的外鍵。SQLite 沒有列鎖，整筆寫入本來就排隊。

### 每一對先後

| 同時                 | 結果                                                                                                 |
| :------------------- | :--------------------------------------------------------------------------------------------------- |
| 很多人送出           | 在執行的鎖上一個接一個，每個人都看得到前一個的結果，所以平均                                         |
| 送出與停用審核員     | 送出先拿到執行的鎖：給了他，停用接著看到並交給別人。停用先：名冊已經沒有他。**不會留在離開的人手上** |
| 送出與加入審核員     | 送出先：沒有人接手，加入的人接著看到並接手。加入先：直接給他。**不會有人可分派卻還有單位沒有人接手** |
| 兩位審核員同時被停用 | 任務的鎖讓它們一前一後；後面那一個看得到前面交過來的                                                 |
| 停用與存決策草稿     | 草稿先鎖單位再確認仍歸自己；停用先改單位、再讓草稿失效。不會留下別人單位上的有效草稿                 |
| 停用與送出審核       | 都先鎖任務，一前一後                                                                                 |

讀名冊、讀待審都是拿到鎖之後的**另一句** SQL，才看得到等鎖期間別人確認的變動。

### 失敗

沒有人可分派是正常結果。真的出錯（例如名額已經有單位，代表第一次送出被判斷錯）時整個送出退回，標記員看到可以再按一次；不會有「送出了卻沒有單位」。

## 四個數字

一律由單位這張表數，範圍是還沒關閉的那一輪（和「未送出的標記作業」相同）：

| 數字         | 條件                                                                       |
| :----------- | :------------------------------------------------------------------------- |
| 待審         | 歸他、`review_version = 0`。同一輪裡較早的回合都已定稿，所以就是目前的執行 |
| 已完成       | 歸他、`review_version > 0`（第 3 題）                                      |
| 未指派的審核 | 沒有審核員、`review_version = 0`                                           |
| 待仲裁、例外 | 0，由 #781、#1259 換                                                       |

完成檢查的 `counts`：一句數三種狀態。待審、爭議照數；單位的總數**少於**剛才數到的已送出筆數時丟錯，不回 0：那代表有送出沒有成立單位，回合會提早結束。多出來是正常的，兩句之間剛好有人送出。`exceptions` 仍是 0。它要通過 `tests/support/closing.py` 的 `assert_review_counts_hold`。

## 花多少

| 動作                      | 查什麼                                     | 20 萬個待審時                                                               |
| :------------------------ | :----------------------------------------- | :-------------------------------------------------------------------------- |
| 一次送出多出來的          | 名冊與帳號、沒有人接手的、每人待審、寫一列 | 每人待審要掃這一次執行的索引，SQLite 記憶體庫試量約 17 毫秒；其餘和筆數無關 |
| 停用手上有 2 萬個待審的人 | 讀、改成沒有人、分批更新                   | 試量約 0.5 秒                                                               |
| 完成檢查                  | 一次掃描                                   | 約 70 毫秒                                                                  |

以上是 2026-12-23 在開發機上用 SQLite 3.45 的記憶體資料庫、10 位審核員試的，**不含磁碟與 PostgreSQL**；實作時兩種資料庫都要量。送出多出來的時間超過 100 毫秒，就回報，再考慮另存每個人的待審數；現在不存，因為它會和真的數字走偏。

## 關鍵情境

### Scenario: 每個審核單位恰有一位審核員

S421（新的給待審最少的人）是同一條路；S423（改過再送不重新指派）走不到這裡，因為不是第一次送出。

```mermaid
sequenceDiagram
  participant Client
  participant W as AnnotationWriteService（#1317）
  participant A as ReviewAssignment
  participant U as ReviewUnitRepository
  participant D as distribute
  participant DB
  Client->>W: 第一次送出一筆
  W->>DB: 成員資格、名額、紀錄、歷程（#1317 的順序）
  W->>A: unit_submitted(任務, 這一次執行, 名額)
  A->>U: lock_run
  U->>DB: SELECT task_run … FOR NO KEY UPDATE
  Note over A,DB: 別人的送出在這裡等
  A->>U: add：新的單位，還沒有審核員
  A->>DB: 可分派的人、沒有人接手的、每個人手上的待審
  A->>D: 分派
  D-->>A: 這個單位給待審最少的人
  A->>U: assign
  W->>DB: commit
  W->>A: after_reviews_assigned（只有任務、執行與審核員）
  W-->>Client: 200：和沒有審核員時完全相同
```

### Scenario: 沒有人可分派時照樣送得出去

```mermaid
sequenceDiagram
  participant Client
  participant W as AnnotationWriteService
  participant A as ReviewAssignment
  participant DB
  Client->>W: 第一次送出一筆
  W->>A: unit_submitted
  A->>DB: 鎖執行；新增單位；可分派的人是空的
  A-->>W: 沒有人分到
  W->>DB: commit
  W-->>Client: 200：同上，沒有不同的欄位、訊息或錯誤
```

### Scenario: 試標同一筆交給同一位

```mermaid
sequenceDiagram
  participant A as ReviewAssignment
  participant U as ReviewUnitRepository
  participant D as distribute
  A->>U: 沒有人接手的：第二位標記員的單位
  A->>U: pending_load：以資料筆計
  A->>U: item_holders：這一筆的其他單位歸誰、有沒有送出過審核
  A->>D: 粒度是資料筆
  alt 乙手上還有這一筆，仍可分派
    D-->>A: 給乙，不看誰最少
  else 沒有人有
    D-->>A: 給待審資料筆數最少的人
  end
```

### Scenario: 離開草稿後加入的審核員接手待審

```mermaid
sequenceDiagram
  participant Client
  participant M as TaskMemberService 或 accept
  participant R as ReviewRosterRepository
  participant A as ReviewAssignment
  participant DB
  Client->>M: 加入審核員，或接受邀請
  M->>DB: 鎖任務；新增成員資格
  M->>A: reviewer_available(joined=true)
  alt 任務是草稿
    A-->>M: 不做任何事
  else 已離開草稿
    A->>R: append：最後一位，不是仲裁者
    opt 有執行在進行
      A->>DB: 鎖執行；6 個沒有人接手的
      A->>DB: 全部給他：只有他可以分派
    end
  end
  M->>DB: commit
  M-->>Client: 既有的回應；待審是真的數字
```

### Scenario: 重新啟用審核員會恢復勾選

前半段就是 03-03-S344（停用審核員會移出名冊）的交接。

```mermaid
sequenceDiagram
  participant Client
  participant M as TaskMemberService
  participant H as ReviewerWorkRelease
  participant A as ReviewAssignment
  participant DB
  Client->>M: 停用審核員
  M->>DB: 鎖任務、那一列；狀態改成停用
  M->>H: release
  H->>A: hand_over
  A->>DB: 鎖執行；他待審的改成沒有人接手；草稿失效
  A->>DB: 分給其他可分派的人
  M->>DB: commit
  Client->>M: 重新啟用
  M->>DB: 狀態改回啟用；名冊那一列本來就留著
  M->>A: reviewer_available(joined=false)
  A->>DB: 只分沒有人接手的；別人手上的不動
  M->>DB: commit
```

## 資料模型異動

- 字典：`docs/diagrams/architecture/data-table-dictionary.mdx`
- ER：`docs/diagrams/architecture/database-schema.er.json`

| 表                                      | 異動                                            | 欄位／索引                                                                                                   | 波及的表                                        | Alembic migration 可逆           | SQLite 與 PostgreSQL 的差異  |
| :-------------------------------------- | :---------------------------------------------- | :----------------------------------------------------------------------------------------------------------- | :---------------------------------------------- | :------------------------------- | :--------------------------- |
| `annotation_review_unit`                | 新增，取代字典的 `annotation_review_submission` | 七欄；索引 `(run_id, reviewer_membership_id, review_version)`；三個 CHECK                                    | `task_annotation_assignment`、`task_membership` | 可以，有條件，見下               | 無                           |
| `annotation_review_draft`               | 新增                                            | 照字典，加 `answer_version`；部分唯一 `(assignment_id, reviewer_membership_id) WHERE invalidated_at IS NULL` | 同上                                            | 可以；草稿會遺失                 | `decision_payload` 是 `json` |
| `annotation_review_submission_revision` | 新增                                            | 六欄；唯一 `(assignment_id, version)`；只能追加的觸發器                                                      | `annotation_review_unit`                        | 同第一列                         | 觸發器各自的寫法，同 #774    |
| `annotation_review_decision`            | 只改字典                                        | `review_submission_id` 換成 `assignment_id`，外鍵改指單位；標明需要時才建                                    | —                                               | —                                | —                            |
| `task_reviewer_roster_member`           | 資料                                            | 上線時補排後來加入的人                                                                                       | —                                               | 降版不還原：分不出來，留著也無害 | 無                           |

一個 revision，接在 #774 的後面；中間有別的就接當時的 head。

**升版**：建三張表、索引、觸發器，然後補資料，影響的列數最多是全部已送出的紀錄：

1. 沒有關閉的那一輪、任務不是草稿：這一輪開始之後加入、啟用中、不在名冊上的審核員，排到名冊最後（第 4 題 (a)）
2. 每一份已送出的紀錄新增一列單位，沒有審核員
3. 正在進行的執行：照第一次送出的先後，試標以資料筆、正式標記以單位，輪流分給可分派的人（名冊順序，平台帳號啟用中）。那時每個人手上都是 0，所以輪流就是「最少的先給」

每批 500 列。只做一次，重跑升版不會再分：表已經存在。補分不經過通知的接點。

**降版**：先檢查有沒有任何單位 `review_version > 0`；有就丟錯停下，什麼都還沒動。沒有就刪三張表。再升版會重新補分，結果可能換人。

## 權限檢查點

沒有新的入口。這一層守的是：

| 規則                                       | 在哪裡成立                                                                                                               |
| :----------------------------------------- | :----------------------------------------------------------------------------------------------------------------------- |
| 沒有任何角色能指定某個單位給某人           | 沒有這種函式：`assign` 只有 `ReviewAssignment` 呼叫                                                                      |
| 標記員不知道由誰審、有沒有人審             | 送出的回應不變；兩種情況多做的查詢不同，但只差毫秒，和別人同時送出的等待分不開                                           |
| 決策草稿只有本人                           | 草稿的 model 只准 `repository/review_drafts.py` import（`tests/lint/test_review_draft_access.py`）；讀的方法必填成員資格 |
| 不提供「不分對象」的決策與理由             | 本單沒有任何讀 `decision_payload` 的函式；修訂的 model 也只准一個 repository import，由 #1229 加                         |
| 給標記員那一側的答案不帶是誰審、結果是什麼 | `review_lock` 只回兩個是非                                                                                               |

**Hard Rule 6**：分派與狀態只讀名額、紀錄的狀態、成員資格與清單順序，不讀標準答案、切分或作答內容，所以測試集的那一筆沒有不同；以只差切分與答案的兩份資料集比對每一個單位歸誰。log 只有筆數，沒有識別碼。

**Hard Rule 5**：不讀輸出類型、任務設定或任務名稱。

## 測試

整合測試兩種資料庫都跑，路徑在 `backend/tests/`。

| 驗什麼                                                                                                                              | 檔案                                                                                                              |
| :---------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------- |
| 分法：最少、平手、粒度、同一筆的三個順序、一次分很多                                                                                | `unit/task/test_review_distribution.py`；另以隨機案例和「每分一個就重新找最小」的笨方法比                         |
| S355、S421、S422、S423                                                                                                              | `integration/task/test_review_assignment_submit.py`，走 #1317 的真端點                                            |
| S424，與第 2 題的三個順序                                                                                                           | `integration/task/test_review_assignment_trial.py`                                                                |
| 03-03-S420（五種，含新加入的排在平手的最後）、S344、S345（三種），仲裁者重新啟用不接手，草稿時不排，舊回合不動，送出過審核的不動    | `integration/task/test_review_assignment_members.py`                                                              |
| #1229 要驗的 S326、S367 等，以準備好的審核紀錄各跑一次，不標編號                                                                    | 同上                                                                                                              |
| 同時：上面那張表的每一列，20 條連線同時送出後每人相差不超過 1；**審核員自己也在送出時沒有死結**，把 R4 改回 `FOR UPDATE` 測試要失敗 | `integration/task/test_review_assignment_race.py`，PostgreSQL 真的連線                                            |
| 狀態：每一種組合；`unit_state` 數起來等於 `counts`；少一列就丟錯；沒有人接手擋住回合完成                                            | `integration/task/test_review_unit_state.py`；`assert_review_counts_hold`                                         |
| 四個數字：成員清單、審核指派區塊、確認視窗同一個來源                                                                                | `integration/task/test_review_workload.py`                                                                        |
| 平台帳號停用的人：不給新的、手上的不動；只剩他時沒有人接手                                                                          | `integration/task/test_review_assignment_accounts.py`                                                             |
| 草稿失效；沒有讀取的路                                                                                                              | `integration/task/test_review_draft_release.py`；`lint/test_review_draft_access.py`                               |
| 遷移：補分平均、補排名冊、別輪不分、有審核時拒絕降版、觸發器                                                                        | `integration/test_review_unit_migration.py`                                                                       |
| 隔離                                                                                                                                | `integration/task/test_review_assignment_isolation.py`：兩份資料集、送出的回應在有人與沒有人可分派時逐字相同、log |
| 歷程的可見範圍重跑，`reviews` 是真的                                                                                                | #774 的 `test_history_reader_reviewer.py` 加真的指派                                                              |
| 大量                                                                                                                                | `integration/task/test_review_assignment_volume.py`：20 萬個單位，查詢計畫沒有掃整張表；時間量測並記下            |

會因此失敗的既有測試：`tests/support/annotation_work.py` 的 `add_record` 寫已送出的紀錄時要同時寫單位，否則 `counts` 會丟錯；`SubmittedAwaitReview` 的單元測試刪掉；清資料的兩份名單加三張表，修訂那一張用 `triggers_lifted`；`test_workload.py` 的固定 0。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`

| 節                              | 異動 | 摘要                                         |
| :------------------------------ | :--- | :------------------------------------------- |
| §審核的指派與單位狀態（規劃中） | 新增 | 規則、分層、類別圖、送出的時序圖             |
| §47 張表的歸屬                  | 修改 | 表名換成 `annotation_review_unit`            |
| §已知限制「標記作業的鎖順序」   | 修改 | 多兩層；成員資格的列鎖用不擋外鍵檢查的那一種 |
| §決策紀錄                       | 新增 | 一列                                         |

`error-codes.mdx`、`endpoint-authorization.mdx` 不改。

## 給使用者的介面說明

本次無共用元件異動（`app/core/` 不改）。後面六張單用的介面在 `api-contract.md`。

## 要請別的單改的

| 單        | 要改什麼                                                                                                |
| :-------- | :------------------------------------------------------------------------------------------------------ |
| **#1317** | 第 5a 步與 `lock_member` 的鎖改成 `FOR NO KEY UPDATE`（R4）。它先實作，最好一開始就這樣寫；否則由本單改 |
| #1229     | 停用、移除的動作不再由它登錄；它寫修訂、`review_version`、`reviewed_at`、`settled_at`                   |
| #1228     | 草稿表已經有了，讀寫加在 `repository/review_drafts.py`；存之前先鎖單位再確認仍歸自己                    |
| #1258     | `unit_state` 用本單的運算式；它的 `arbitration_items` 照舊由它加，本單的實作回 0                        |
| #781      | 仲裁票的 `review_revision_id` 仍指修訂那一張，表名不變                                                  |

## 待決

| #   | 問題                                                                             | 本設計                                                                                     | 改變時影響                                                                                                                                                                                                                         |
| :-- | :------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | 平台帳號被停用或刪除的審核員，還分不分給他？（維護者）                           | **(b)**：不給新的；手上的等他在任務裡被停用或移除才動。只有 `assignable` 之後的一個過濾    | **(a)** 多三件事：帳號停用與刪除時要走遍他的每一個任務、各自鎖任務並 `hand_over`；帳號啟用時同樣 `distribute`；`account` 要通知 `task`，方向和現在相反，得由組裝點接一個接點，或改用背景工作並接受晚幾秒。**(c)** 只要拿掉那個過濾 |
| 2   | 照 (b)，全部審核員的帳號都停用時送出的單位沒有人接手；帳號重新啟用時任務不會知道 | 下一次有人送出、或名冊有任何變動時就補上。全部都送完了的話，專案負責人停用再啟用那位審核員 | 和第 1 題一起看；(a) 沒有這個問題                                                                                                                                                                                                  |
