# System Design

本文件是 change `annotation-review-assignment`（issue #1327）的後端設計，脈絡基準是同目錄的 `system-analysis.md`，用詞也照它。它的五題都已決定，全部照建議；決議與後來發現的問題在 `clarification.md`，本文以 Qn 指它。本單還沒有程式。

沒有畫面，也沒有新的端點。本單接在 #774 與 #1317 之後；兩張都做完了，2026-12-24 照程式對過。

## 決定

| #   | 決定                                                                                                                                                       | 沒選的做法                               | 這樣做的代價                                                                                                              |
| :-- | :--------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------- | :------------------------------------------------------------------------------------------------------------------------ |
| R1  | 一個審核單位**一列** `annotation_review_unit`，第一次送出時新增；指派、送出過幾次審核、有沒有定稿都在這一列。它取代字典裡的 `annotation_review_submission` | 在名額上加欄位；或指派與提交各一張表     | 名額要重建整張表（SQLite 加不了複合外鍵），鎖也會混在一起。兩張表則每次問狀態都要合起來看。代價是字典的一張表改名、換意思 |
| R2  | 所有會動的時機用**同一個分法** `distribute`。成員異動把這一次執行裡沒有人接手的全部分出去；送出只分自己那一個，積欠的在回應之後由背景工作分（Q10）         | 送出、停用、加入各寫一套                 | 每次第一次送出多一件背景工作。換到送出做的事固定，不洩漏有沒有審核員                                                      |
| R3  | 分派時鎖**那一次執行**（`task_run` 一列），而且是交易裡最後拿的鎖                                                                                          | 鎖任務；不鎖、靠重試；鎖每位審核員       | 同一個任務的送出在最後幾毫秒排隊，別的任務不受影響。見[§同時發生](#同時發生)                                              |
| R4  | 鎖**成員資格**的列鎖一律用 `FOR NO KEY UPDATE`，包含 #1317 鎖自己其他角色的那一步；`task_run` 也用這一種                                                   | `FOR UPDATE`                             | #1317 已經這樣做（`other_roles`、`lock_member`）。改回去會死結，見同一節                                                  |
| R5  | 定稿記成 `settled_at`，**在造成它的那個動作裡寫一次**；狀態由這一列推出來，全平台只有一段運算式                                                            | 每次從決策、票與收尾重新算；或另存狀態欄 | 「存」了一個判斷的結果，靠契約測試守住它和證據一致。換到二十萬筆能直接篩，#1350 接上時讀的一方都不必改                    |
| R6  | 審核的修訂與決策草稿的表在本單建；**逐輸出決策 `annotation_review_decision` 不建**                                                                         | 六張都建；或只建單位一張                 | 逐輸出的決策要從最新一份修訂讀。它本來就只是那一份的投影，現在沒有人需要在資料庫裡篩它                                    |
| R7  | 上線前的單位由**遷移**補分，不留一個只跑一次的程式                                                                                                         | 開機時跑；每日工作                       | 遷移裡有一小段分法。那時每個人手上都是 0，所以就是照名冊輪流，不必抄 `distribute`                                         |

## 分層與類別

都在 `backend/app/modules/task/`。

| 層         | 檔案                                                                                                                  | 狀態 | 做什麼                                                                                                                                   |
| :--------- | :-------------------------------------------------------------------------------------------------------------------- | :--- | :--------------------------------------------------------------------------------------------------------------------------------------- |
| 純函式     | `review_distribution.py`                                                                                              | 新增 | `distribute`：誰最少、同一筆給同一位；標記階段對到粒度的一張表                                                                           |
| Service    | `service/review_assignment.py`                                                                                        | 新增 | `ReviewAssignment`：單位成立、有人可以分派了；`ReviewerWorkRelease`：交接處理器；`after_reviews_assigned`：#740 的接點，現在只記一行 log |
| Service    | `service/review_progress.py`                                                                                          | 新增 | `RecordedReviews`：`REVIEW_PROGRESS` 的真的實作                                                                                          |
| Service    | `service/review_facts.py`                                                                                             | 新增 | 給後面的單的讀取，見 `api-contract.md`                                                                                                   |
| Repository | `repository/review_units.py`                                                                                          | 新增 | 單位的查詢與寫入；狀態的運算式 `unit_state`；列舉 `review_units`                                                                         |
| Repository | `repository/review_drafts.py`                                                                                         | 新增 | 只有 `invalidate`；讀寫由 #1228 加在這裡                                                                                                 |
| Repository | `repository/rosters.py`                                                                                               | 修改 | `append`：排到名冊最後                                                                                                                   |
| Service    | `service/review_hand_out.py`、`service/review_backlog.py`                                                             | 新增 | 同步 session 上唯一的一段分派；回應之後的背景工作與它的交出                                                                              |
| Repository | `repository/review_hand_out.py`                                                                                       | 新增 | 鎖執行、等著的單位、負荷與指派的句子                                                                                                     |
| Tasks      | `tasks.py`、`app/worker.py`                                                                                           | 修改 | `assign_waiting_reviews`；每日工作 `assign_all_waiting_reviews`                                                                          |
| Service    | `service/member_lapse.py`                                                                                             | 修改 | 登錄 `ReviewerWorkRelease`                                                                                                               |
| Service    | `service/members.py`、`service/member_invitations.py`（#1312 合併後是 `service/invitation_acceptance.py` 的 `_join`） | 修改 | 加入、啟用、接受邀請之後呼叫 `reviewer_available`，在同一個交易裡、讀回那一列與 commit 之前                                              |
| Service    | `service/annotation_writes.py`（#1317）                                                                               | 修改 | `_write` 在 `_remember` 之後、commit 之前多一步；commit 之後呼叫 `after_reviews_assigned`                                                |
| Service    | `service/ready_roster.py`                                                                                             | 新增 | `ready_roster`、`assignable`：誰現在能接審核工作                                                                                         |
| Service    | `service/publication_facts.py`、`service/member_reads.py`                                                             | 修改 | 審核員人數與 `reviewer_shortfall` 改用 `ready_roster`                                                                                    |
| Service    | `service/workload.py`                                                                                                 | 修改 | 待審、已完成、未指派三個數換成真的                                                                                                       |
| Service    | `service/run_progress_reader.py`                                                                                      | 修改 | `REVIEW_PROGRESS` 指向 `RecordedReviews`，刪掉 `SubmittedAwaitReview`                                                                    |
| Service    | `service/history_reader.py`（#774）                                                                                   | 修改 | `REVIEW_STANDINGS` 換成 `review_facts.py` 的實作，只回 `reviews`；只能換這裡，`HistoryReader(standings=…)` 有 lint 擋                    |
| Models     | `models/review_units.py`、`review_drafts.py`、`review_revisions.py`                                                   | 新增 | 三張表                                                                                                                                   |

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
  }
  class AnnotationReviewUnit {
    <<model>>
    +assignment_id UUID
    +task_id UUID
    +run_id UUID
    +dataset_item_id UUID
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
| `dataset_item_id`        | 那個名額的資料筆，成立時從名額抄過來，之後不變（Q11）          |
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

`unit_state(assignment_id)` 回一段 SQL 運算式（以主鍵查這一列的子查詢），任何讀名額的查詢都能拿來選、篩、分組；不收「是誰在問」。它就是 #1258 規劃在 `REVIEW_PROGRESS` 上的 `unit_state`；本單先做（Q7），把它放上 Protocol，#1258 接同一個。Python 端的合計用同一段條件，不另寫。

**誰寫 `settled_at`**：

| 什麼時候                                                 | 哪張單       |
| :------------------------------------------------------- | :----------- |
| 審核送出，每一項都是通過而且沒有改過答案（含改判成這樣） | #1229        |
| 最後一個爭議項被仲裁、裁定或收尾解決                     | #1350、#1259 |

只寫一次，之後不清空；要在寫入證據的同一個交易裡，並且只能經 `ReviewUnitRepository`。本單不寫它，以準備資料驗讀的那一邊。

### 決策草稿與修訂

- **草稿** `annotation_review_draft`：照字典，不加欄位；`assignment_id` 的外鍵指向**單位**，不指向名額，理由見[§鎖的順序](#鎖的順序)。`version` 是草稿自己的版本。每一個決策記著它看的那一種答案的指紋，和哪幾項改過修正內容一起放在 `decision_payload`，形狀由 #1228 定；標記員改過再送時，只有指紋不同的那幾種不還原，所以不需要整份答案的版本（P5）。失效的留著，但沒有讀取的路。
- **修訂** `annotation_review_submission_revision`：每次送出一份，多 `answer_version`：送出的是整份，那時答案已經鎖住，記整份的版本就夠。「通過但改過答案」記在 `decision_payload` 裡每一項的 `answer_changed`，送出那一刻比對一次；形狀由 #1229 定。**兩種資料庫都以觸發器擋修改與刪除**，寫法同 #774。
- **逐輸出決策**：不建。#1229 之後真的需要在資料庫裡篩決策時再加。

## 指派

### 誰可以分派

`service/ready_roster.py` 的 `ready_roster(db, task_id)`：名冊上、成員資格啟用中、**平台帳號也啟用中**的人，照名冊順序，標著是不是仲裁者（Q2）。扣掉仲裁者就是可分派的人（`assignable`）。每次分派都重讀。

**同一個條件用在三個地方**，不各寫一份（Q4）：

| 誰                                                          | 用來判斷                                                                               |
| :---------------------------------------------------------- | :------------------------------------------------------------------------------------- |
| `distribute` 之前                                           | 分給誰                                                                                 |
| `PublicationFactsReader.read` 的 `reviewers`、`arbiters`    | 發布的審核員人數夠不夠，與概覽寫的目前人數。不夠時照現有的代碼與句子，不說是帳號的關係 |
| 停用與移除的試算 `reviewer_shortfall`：扣掉他之後是不是空的 | 之後還有沒有別人能收新的審核工作                                                       |

標記員那一側不變：帳號停用而成員資格啟用中的標記員照樣算人數、照樣被指派（#1146 的裁定）。設定分頁的「已勾選 N 人」也不變，它說的是名冊。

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

| 時機                                 | 做什麼                                                                        | 在哪裡                                  |
| :----------------------------------- | :---------------------------------------------------------------------------- | :-------------------------------------- |
| 第一次送出                           | `unit_submitted`：鎖執行、新增那一列、只分這一個                              | `_write`：`_remember` 之後、commit 之前 |
| 第一次送出的回應之後                 | 背景工作 `assign_waiting_reviews`：分批把沒有人接手的分出去                   | router 的 `BackgroundTasks` → Celery    |
| 每日                                 | `assign_all_waiting_reviews`：每一個進行中的任務補一次                        | `DAILY_JOBS`                            |
| 改過再送、存草稿、同內容重送         | 不呼叫                                                                        | —                                       |
| 停用、移除審核員                     | `hand_over`：鎖執行；他待審的改成沒有人接手；那些單位的草稿失效；`distribute` | 交接處理器，成員異動的交易裡            |
| 重新啟用審核員                       | `distribute`。原本是仲裁者時他不在可分派的人裡，自然不接手                    | `TaskMemberService.set_status`          |
| 加入審核員、接受邀請，任務已離開草稿 | 排到名冊最後、不是仲裁者，再 `distribute`                                     | `TaskMemberService.add`、`accept`       |
| 同上，任務是草稿                     | 不做任何事                                                                    | 同上                                    |
| 停用、移除、啟用標記員或專案負責人   | 不做任何事                                                                    | —                                       |
| 退回草稿、開下一回合、開始正式標記   | 不做任何事：舊執行的單位不再有人動，新的執行從 0 開始                         | —                                       |
| 排除一筆標記作業                     | 不做任何事                                                                    | —                                       |

- 要分的永遠是**正在進行的那一次執行**（`running_run`）。沒有執行在進行時，加入的人只排進名冊。
- 一位審核員送出過審核的單位不會被 `hand_over` 動到：條件是 `review_version = 0`。
- 不寫歷程，也不寫稽核；成員異動自己的稽核（#1310）照舊，同一個交易。
- 不寫成員資格那一列。之後真的要更新它的人，要照 `touch_membership` 把 `updated_at` 寫回原值：送出能不能再改是看它。
- 不看單位是誰標的：審核員就是標記這一筆的人時照樣分給他（規格 04-02 §審核指派 第 12 條）。一個人兼三種角色時，鎖都在他自己的同一個交易裡。

## 同時發生

### 鎖的順序

既有的順序後面接兩層，可以跳過、不可以倒過來：

`task` → `task_membership` → 名額 → `annotation_record` 與歷程 → **`task_run`** → **審核單位、草稿**

拿到 `task_run` 的鎖之後，不再去等任何人的 `task`、成員資格或名額，所以它不會是死結的一環。

| 誰                     | 拿哪些                                                                                        |
| :--------------------- | :-------------------------------------------------------------------------------------------- |
| 第一次送出             | 自己的成員資格 → 自己的名額、紀錄、歷程 → 執行 → 單位                                         |
| 停用、移除、啟用、加入 | 任務 → 那一列成員資格 → 執行 → 單位、草稿                                                     |
| 送出審核（#1229）      | 任務 → 自己的成員資格 → 名額 → 單位。不必鎖執行：它不分派。成員資格同樣用 `FOR NO KEY UPDATE` |
| 存決策草稿（#1228）    | 單位 → 草稿。不鎖成員資格：鎖到單位之後才確認仍歸自己                                         |

**為什麼要用弱的鎖（R4）**：把單位指給審核員乙時，外鍵會在乙的成員資格上拿 `FOR KEY SHARE`。如果 #1317 鎖自己其他角色的那一步（`other_roles`）用 `FOR UPDATE`，兩者互斥。乙自己也是標記員、剛好同時送出時：乙拿著自己的審核員那一列在等執行的鎖，另一個人拿著執行的鎖在等乙那一列，就死結了。`FOR NO KEY UPDATE`（SQLAlchemy 的 `with_for_update(key_share=True)`）和 `KEY SHARE` 不互斥，而對 #1317 要擋的「同時停用」仍然有效，因為停用是一般的 `UPDATE`。`lock_member` 同理。名額的鎖不必改：分派只改單位的審核員那一欄，不會檢查別人名額的外鍵。SQLite 沒有列鎖，整筆寫入本來就排隊。

**拿著單位的鎖時，不得寫入指向名額的外鍵**。新增一列時，外鍵檢查要拿被指的那一列的 `KEY SHARE`；送出審核拿著名額的 `FOR UPDATE` 在等單位，草稿若指向名額，就會拿著單位在等名額，兩邊互等。所以草稿和修訂一樣指向單位。之後要在鎖住單位之後新增的表（仲裁票、例外收尾），也要先鎖名額，或者指向單位。

**`lock_unit` 用寫入來鎖**：`UPDATE annotation_review_unit SET review_version = review_version WHERE …`，不是 `SELECT … FOR NO KEY UPDATE`。SQLite 會忽略 `FOR` 子句，兩個視窗就會讀到同一個草稿版本、都以為自己沒有過期。`UPDATE` 在 PostgreSQL 拿的就是不擋外鍵檢查的列鎖，在 SQLite 則先拿到寫入鎖。它要排在讀草稿之前；沒有更新到列就是沒有這個單位。

### 每一對先後

| 同時                   | 結果                                                                                                                        |
| :--------------------- | :-------------------------------------------------------------------------------------------------------------------------- |
| 很多人送出             | 在執行的鎖上一個接一個，每個人都看得到前一個的結果，所以平均                                                                |
| 送出與停用審核員       | 送出先拿到執行的鎖：給了他，停用接著看到並交給別人。停用先：名冊已經沒有他。**不會留在離開的人手上**                        |
| 送出與加入審核員       | 送出先：沒有人接手，加入的人接著看到並接手。加入先：直接給他。**不會有人可分派卻還有單位沒有人接手**                        |
| 兩位審核員同時被停用   | 任務的鎖讓它們一前一後；後面那一個看得到前面交過來的                                                                        |
| 停用與存決策草稿       | 草稿先鎖單位再確認仍歸自己；停用先改單位、再讓草稿失效。不會留下別人單位上的有效草稿                                        |
| 第一次存草稿與送出審核 | 送出拿著名額在等單位時，草稿的外鍵只檢查單位與成員資格，不等名額，所以存完就放開。誰先誰後都成立；送出後草稿失效由 #1229 做 |
| 兩個視窗動同一個單位   | `lock_unit` 是寫入，兩種資料庫都一前一後；後面那一個讀得到前面已經存下的                                                    |
| 停用與送出審核         | 都先鎖任務，一前一後                                                                                                        |

讀名冊、讀待審都是拿到鎖之後的**另一句** SQL，才看得到等鎖期間別人確認的變動。

### 失敗

沒有人可分派是正常結果。真的出錯（例如名額已經有單位，代表第一次送出被判斷錯）時整個送出退回，標記員看到可以再按一次；不會有「送出了卻沒有單位」。

## 四個數字

一律由單位這張表數，範圍是**任務指著的那一輪**（`task.current_run_cycle_id`，Q5）：上次退回草稿之後的全部回合。結案會關閉那一輪，但任務仍指著它，所以完成之後數字還在；退回草稿之後才歸零。「未送出的標記作業」照舊只看還沒關閉的，結案時本來就是 0。

| 數字         | 條件                                                                         |
| :----------- | :--------------------------------------------------------------------------- |
| 待審         | 歸他、`review_version = 0`。同一輪裡較早的回合都已定稿，所以就是目前這一回合 |
| 已完成       | 歸他、`review_version > 0`（第 3 題）                                        |
| 未指派的審核 | 沒有審核員、`review_version = 0`                                             |
| 待仲裁、例外 | 0，由 #1350、#1259 換                                                        |

完成檢查的 `counts`：一句數三種狀態。待審、爭議照數；單位的總數**少於**剛才數到的已送出筆數時丟錯，不回 0：那代表有送出沒有成立單位，回合會提早結束。多出來是正常的，兩句之間剛好有人送出。`exceptions` 仍是 0。它要通過 `tests/support/closing.py` 的 `assert_review_counts_hold`。

## 花多少

2026-12-24 在 GitHub 的 `ubuntu-latest` 上量（負載 0.8 到 2.1，SQLite 在磁碟上，PostgreSQL 16 量之前先 `VACUUM ANALYZE`），一次執行有 20 萬個單位、10 位審核員，每一項五次，單位是毫秒，寫「中位數／最大值」。升版那一列是修正 7.5 之前量的，遷移沒有改：

| 動作                                     |         SQLite |     PostgreSQL |
| :--------------------------------------- | -------------: | -------------: |
| 送出裡分派的那一段，沒有別的單位         |           3／4 |           6／6 |
| 同上，正式標記，20 萬個待審              |         24／24 |         18／24 |
| 同上，正式標記，積欠 20 萬個             |           3／3 |           5／5 |
| 同上，試標，20 萬個待審                  |         31／32 |         21／21 |
| 同上，試標，積欠 20 萬個                 |           4／4 |           5／6 |
| 停用手上有 2 萬個以上待審的人，正式標記  |   1,914／2,634 |   3,428／8,175 |
| 同上，試標                               |   1,834／2,295 |   1,977／2,610 |
| 完成檢查，正式標記                       |         54／55 |         25／39 |
| 完成檢查，試標                           |       358／362 |         33／33 |
| 背景工作分完 20 萬個（101 批），正式標記 |         38,858 |         56,271 |
| 同上，試標                               |         69,324 |         63,238 |
| 背景工作一批握著執行的鎖，最久的一次     |          1,358 |          1,040 |
| 升版：20 萬個已送出的建單位並補分        | 13,969／14,418 | 16,732／16,794 |

PostgreSQL 還沒有統計過那一回合時（先有 20 萬個以上較早的單位並統計過，關掉自動統計，再建新的試標；每筆兩個待審單位、三位審核員接手，停用量三次）：

| 動作                       | 500 筆，修正前 | 500 筆 | 5,000 筆 |
| :------------------------- | -------------: | -----: | -------: |
| 送出裡分派的那一段         |          9／10 |  7／10 |   10／12 |
| 停用手上有三分之一待審的人 | 78,624／83,218 | 71／81 | 453／526 |
| 背景工作分完全部           |          4,724 |     91 |      761 |
| 完成檢查                   |           2／4 |   2／4 |     6／7 |

- 修正前，資料庫把還沒統計過的回合當成只有一列，三張表接起來時逐列比對。現在每個單位各自以完整的鍵去查，不受統計影響。代價是統計正確時，背景工作分 20 萬個在 PostgreSQL 上由 30 秒變成 56 秒；它在背景執行，一批握著鎖最久 1.4 秒。
- 沒有把資料筆記在單位上之前，試標、20 萬個待審那一項是 480 與 175 毫秒（`clarification.md` Q11）。
- PostgreSQL 剛大量寫入、還沒自動清理時，同一項在忙碌的開發機上量到約 150 毫秒；清理之後只讀索引。
- 升版的程式最多用 115 MB，不隨筆數變大。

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

| 表                                      | 異動                                            | 欄位／索引                                                                                                                | 波及的表                                        | Alembic migration 可逆           | SQLite 與 PostgreSQL 的差異  |
| :-------------------------------------- | :---------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------ | :---------------------------------------------- | :------------------------------- | :--------------------------- |
| `annotation_review_unit`                | 新增，取代字典的 `annotation_review_submission` | 八欄；索引 `(run_id, reviewer_membership_id, review_version, dataset_item_id)`；三個 CHECK                                | `task_annotation_assignment`、`task_membership` | 可以，有條件，見下               | 無                           |
| `annotation_review_draft`               | 新增                                            | 照字典，`assignment_id` 單欄外鍵指向單位；部分唯一 `(assignment_id, reviewer_membership_id) WHERE invalidated_at IS NULL` | `annotation_review_unit`、`task_membership`     | 可以；草稿會遺失                 | `decision_payload` 是 `json` |
| `annotation_review_submission_revision` | 新增                                            | 六欄；唯一 `(assignment_id, version)`；只能追加的觸發器                                                                   | `annotation_review_unit`                        | 同第一列                         | 觸發器各自的寫法，同 #774    |
| `annotation_review_decision`            | 只改字典                                        | `review_submission_id` 換成 `assignment_id`，外鍵改指單位；標明需要時才建                                                 | —                                               | —                                | —                            |
| `task_reviewer_roster_member`           | 資料                                            | 上線時補排後來加入的人                                                                                                    | —                                               | 降版不還原：分不出來，留著也無害 | 無                           |

一個 revision，`e5a8c1d74f20`，接在 #1280 的 `d8b4f6a21c95` 後面（`design.md` §合併順序）。

**升版**：建三張表、索引、觸發器，然後補資料，影響的列數最多是全部已送出的紀錄：

1. 沒有關閉的那一輪、任務不是草稿：這一輪開始之後加入、啟用中、不在名冊上的審核員，排到名冊最後（第 4 題 (a)）
2. 每一份已送出的紀錄新增一列單位，沒有審核員
3. 正在進行的執行：照第一次送出的先後，試標以資料筆、正式標記以單位，輪流分給可分派的人（名冊順序，平台帳號啟用中）。那時每個人手上都是 0，所以輪流就是「最少的先給」

輪到第幾個先用一句 SQL 編進暫時的表，再每次分 500 個，不把整次執行讀進程式。補分不經過通知的接點。

**升版失敗之後可以再跑一次**。SQLite 的建表不隨交易退回，資料會：中斷之後表留著、版本沒有前進。所以 SQLite 的升版開頭先刪掉上次留下的三張表，再從頭做。那時還沒有任何程式用過它們，裡面沒有使用者的東西；保險起見先看留下的單位有沒有 `review_version > 0`、修訂有沒有任何一列，有就停下。名冊的補排是資料，會跟著交易退回。結果和沒有中斷過相同。PostgreSQL 整個退回，不需要這一步。

**降版**：先檢查有沒有任何單位 `review_version > 0`，或修訂那張表有任何一列；其中一個成立就丟錯停下，什麼都還沒動。沒有就刪三張表，依外鍵的相反順序、都用 `IF EXISTS`；SQLite 中斷之後再降一次，表已經不在就跳過檢查與刪除。再升版會重新補分，結果可能換人。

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

| 驗什麼                                                                                                                              | 檔案                                                                                                                    |
| :---------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------- |
| 分法：最少、平手、粒度、同一筆的三個順序、一次分很多                                                                                | `unit/task/test_review_distribution.py`；另以隨機案例和「每分一個就重新找最小」的笨方法比                               |
| 04-02-S355、S421、S422、S423                                                                                                        | `integration/task/test_review_assignment_submit.py`，走 #1317 的真端點                                                  |
| 04-02-S424，與第 2 題的三個順序（S425 的情境，以準備好的審核紀錄，不標編號）                                                        | `integration/task/test_review_assignment_trial.py`                                                                      |
| 03-03-S420（五種，含新加入的排在平手的最後）、S344、S345（三種），仲裁者重新啟用不接手，草稿時不排，舊回合不動，送出過審核的不動    | `integration/task/test_review_assignment_members.py`                                                                    |
| #1229 要驗的 03-03-S174、S326 與 04-02-S367，以準備好的審核紀錄各跑一次，不標編號                                                   | 同上                                                                                                                    |
| 同時：上面那張表的每一列，20 條連線同時送出後每人相差不超過 1；**審核員自己也在送出時沒有死結**，把 R4 改回 `FOR UPDATE` 測試要失敗 | `integration/task/test_review_assignment_race.py`，PostgreSQL 真的連線                                                  |
| 狀態：每一種組合；`unit_state` 數起來等於 `counts`；少一列就丟錯；沒有人接手擋住回合完成                                            | `integration/task/test_review_unit_state.py`；`assert_review_counts_hold`                                               |
| 四個數字：成員清單、審核指派區塊、確認視窗同一個來源；結案之後仍在、退回草稿之後歸零                                                | `integration/task/test_review_workload.py`                                                                              |
| 04-02-S426（四種）、S427（兩種）                                                                                                    | `integration/task/test_review_assignment_accounts.py`                                                                   |
| 草稿失效；沒有讀取的路                                                                                                              | `integration/task/test_review_draft_release.py`；`lint/test_review_draft_access.py`                                     |
| 遷移：補分平均、補排名冊、別輪不分、有審核時拒絕降版、觸發器；SQLite 升版在建完表之後、補分到一半各中斷一次再跑，降版中斷再跑       | `integration/test_review_unit_migration.py`                                                                             |
| 隔離                                                                                                                                | `integration/task/test_review_assignment_isolation.py`：兩份資料集、送出的回應在有人與沒有人可分派時逐字相同、log       |
| 歷程的可見範圍重跑，`reviews` 是真的                                                                                                | #774 的 `test_history_reader_reviewer.py` 加真的指派                                                                    |
| 發布的人數與確認視窗的警告用同一個條件                                                                                              | `integration/task/test_publication_reviewers.py`；改 `test_publication_facts.py` 裡「帳號停用仍算」那一則的審核員那一半 |
| 大量                                                                                                                                | `integration/task/test_review_assignment_volume.py`：20 萬個單位，查詢計畫沒有掃整張表；時間量測並記下                  |

會因此失敗的既有測試：`tests/support/annotation_work.py` 的 `add_record` 寫已送出的紀錄時要同時寫單位，否則 `counts` 會丟錯；`SubmittedAwaitReview` 的單元測試刪掉；清資料的兩份名單加三張表，修訂那一張用 `triggers_lifted`；`test_workload.py` 的固定 0。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`

| 節                            | 異動 | 摘要                                         |
| :---------------------------- | :--- | :------------------------------------------- |
| §審核的指派與單位狀態         | 新增 | 規則、分層、類別圖、送出的時序圖             |
| §49 張表的歸屬                | 修改 | 表名換成 `annotation_review_unit`            |
| §已知限制「標記作業的鎖順序」 | 修改 | 多兩層；成員資格的列鎖用不擋外鍵檢查的那一種 |
| §決策紀錄                     | 新增 | 一列                                         |

`error-codes.mdx`、`endpoint-authorization.mdx` 不改。

## 給使用者的介面說明

本次無共用元件異動（`app/core/` 不改）。後面六張單用的介面在 `api-contract.md`。

## 要請別的單改的

| 單        | 要改什麼                                                                                                                                            |
| :-------- | :-------------------------------------------------------------------------------------------------------------------------------------------------- |
| **#1317** | 不必再改：鎖是 `FOR NO KEY UPDATE`；找下一筆在 commit 之後，`unit_submitted` 接在 `_remember` 與 `commit` 之間                                      |
| #1229     | 停用、移除的動作不再由它登錄；改判要比成員資格仍是歸他的那一份，重新加入的人不能改判（Q9）；它寫修訂、`review_version`、`reviewed_at`、`settled_at` |
| #1228     | 草稿表已經有了，答案的指紋記在每一個決策裡（P5）。讀寫加在 `repository/review_drafts.py`；存之前先鎖單位再確認仍歸自己                              |
| #1258     | `unit_state` 用本單的運算式；它的 `arbitration_items` 照舊由它加，本單的實作回 0                                                                    |
| #1350     | 仲裁票的 `review_revision_id` 仍指修訂那一張，表名不變                                                                                              |

## 換版

完成檢查遇到「已送出卻沒有單位」就失敗。升版之後還有舊的程式在收送出，就會留下這種紀錄，那個任務從此結束不了。所以**先停舊的服務，再升版**（Q8）：Compose 的換版會重建 `backend`，但一次性的 `migrate` 在它之前跑，要先明白停掉 `backend`。寫進 `CHANGELOG.md` 的升版事項與 `docs/development/workflow/local-development.mdx`。不寫相容的程式。
