# System Design

本文件是 change `annotation-answer-lock`（issue #1319）的後端設計，脈絡基準是同目錄的 `system-analysis.md`，用詞也照它。端點的欄位在 `api-contract.md`，畫面在 `ui-design.md`。名稱在 2026-12-28 照 `main` 的 `464481ad7` 逐一對過；`TK/` 是 `backend/app/modules/task/`，`BT/` 是 `backend/tests/`，`IT/` 是 `backend/tests/integration/task/`。

## 已經有的

| 單    | 檔案                                                                    | 有什麼                                                                          | 本單怎麼用                              |
| :---- | :---------------------------------------------------------------------- | :------------------------------------------------------------------------------ | :-------------------------------------- |
| #1317 | `TK/service/answer_lock.py`                                             | `AnswerLockReader.reason`：回合結束、兼任，只有寫入問它                         | 加兩種原因，讀取也問它                  |
| #1317 | `TK/service/annotation_writes.py`、`TK/repository/annotation_writes.py` | 一次寫入的步驟與鎖：自己的成員資格 → 自己的其他角色 → 名額（`lock_slot`）→ 紀錄 | `_lock_of` 多問審核；`_REFUSALS` 多兩個 |
| #1317 | `TK/service/own_answer.py`                                              | 讀自己那一份作答的唯一一處                                                      | 在這裡算出 `lock`                       |
| #1327 | `TK/service/review_facts.py`                                            | `review_lock`：只有「有沒有送出過」「是不是已定稿」兩個是非；`lock_unit`        | 前者問原因；後者放進 #1229 的接點       |
| #1327 | `TK/models/review_units.py`                                             | `annotation_review_unit`：`review_version`、`settled_at`。第一次送出時成立      | 只讀，不改                              |
| #778  | `frontend/src/components/answer-controls/`                              | 八種控制項的 `readOnly`                                                         | 直接用                                  |
| #1318 | `frontend/src/components/answer-controls/dialogue-sources.tsx`          | 對話串的 `readOnly`；「顯示已標實體」「純文字」照樣能切                         | 直接用，補一則測試                      |
| #1338 | `TK/service/annotation_items.py`、`TK/service/history_reader.py`        | 清單的最後動作只經標記歷程，標記員只算自己的                                    | 不改；隔離測試把清單也比進去            |

## 決定

| #   | 決定                                                                                        | 沒選的做法                                   | 這樣做的代價                                                |
| :-- | :------------------------------------------------------------------------------------------ | :------------------------------------------- | :---------------------------------------------------------- |
| K1  | 四種原因都由 `AnswerLockReader` 回答，寫入與打開一筆問**同一個**；先後在純函式 `first_lock` | 讀取另寫一份判斷                             | `reason` 改成非同步，參數換成一個只有是非的 `LockTarget`    |
| K2  | 平台把事實合成**一個原因**才給出去；試標已定稿給的就是「審核中」                            | 回「審過沒有」「定稿沒有」兩個是非，由畫面合 | 沒有。給兩個的話，試標的人從收到的資料就看得出已經定稿      |
| K3  | 拿到名額的鎖**之後**，另一句 SQL 才問有沒有審核                                             | 標記員也鎖單位那一列                         | 沒有。送出審核也要先拿同一個名額，多鎖沒有用處              |
| K4  | 兩個新的錯誤碼，各對一種提示                                                                | 一個碼加原因欄位                             | 多一個碼。換到和 #1317 的四個 `409` 同一種讀法              |
| K5  | 打開一筆時多一個欄位 `answer.lock`；`changeableAfterSubmission` 不動                        | 併成一個欄位                                 | 畫面要先看 `lock`。後者只說他自己的角色，併進去會變成兩件事 |
| K6  | 送出審核要拿的鎖先寫成一個函式 `lock_for_review`，本單的並行測試就用它                      | 只在文件寫順序，由 #1229 自己組              | 到 #1229 之前，產品的程式沒有人呼叫它                       |

## 分層與類別

沒有新的端點、表或權限；`app/core/` 不改，不加 `ignore_imports`。

| 層         | 檔案                                                             | 狀態 | 做什麼                                                                  |
| :--------- | :--------------------------------------------------------------- | :--- | :---------------------------------------------------------------------- |
| 純函式     | `TK/answer_lock_rules.py`                                        | 修改 | 加 `AnswerLock`、`LockFacts` 與 `first_lock`；`final_by_role` 不變      |
| Service    | `TK/service/answer_lock.py`                                      | 修改 | `AnswerLockReader.reason(db, target)`；`AnswerTarget` 換成 `LockTarget` |
| Service    | `TK/service/annotation_writes.py`                                | 修改 | `_lock_of` 交出 `LockTarget`；兩個原因轉成錯誤                          |
| Service    | `TK/service/own_answer.py`、`TK/service/annotation_workspace.py` | 修改 | 讀自己那一份時一起算出 `lock`                                           |
| Service    | `TK/service/review_facts.py`                                     | 修改 | 加 `lock_for_review`                                                    |
| Repository | `TK/repository/annotation_tasks.py`                              | 修改 | `AnnotationTaskRow.is_running(run_type)`                                |
| Repository | `TK/repository/review_units.py`                                  | 修改 | 加 `lock_slot`                                                          |
| Schemas    | `TK/schemas/annotation_answers.py`                               | 修改 | `AnnotationAnswerData` 多 `lock`                                        |
| 錯誤       | `TK/errors.py`、`backend/app/i18n/{zh-TW,en}/messages.json`      | 修改 | `AnnotationInReviewError`、`AnnotationFinalizedError`                   |

```mermaid
classDiagram
  direction LR
  class AnnotationWriteService {
    <<service>>
    +write(grant, run_type, item_id, body, action) WriteOutcome
  }
  class own_answer {
    <<service own_answer.py>>
    +own_answer(db, task, user_id, share, slot_id, run_type) OwnAnswer
  }
  class AnswerLockReader {
    <<service，修改>>
    +reason(db AsyncSession, target LockTarget) AnswerLock | None
  }
  class LockTarget {
    <<value object，取代 AnswerTarget>>
    +assignment_id UUID
    +run_type RunType
    +is_running bool
    +is_submitted bool
    +is_final_by_role bool
  }
  class first_lock {
    <<純函式，新增>>
    +first_lock(facts LockFacts) AnswerLock | None
  }
  class review_lock {
    <<service review_facts.py>>
    +review_lock(db AsyncSession, assignment_id UUID) ReviewLock
  }
  class lock_for_review {
    <<service review_facts.py，新增>>
    +lock_for_review(db AsyncSession, task_id UUID, assignment_id UUID) ReviewUnitRow | None
  }
  AnnotationWriteService --> AnswerLockReader
  own_answer --> AnswerLockReader
  AnswerLockReader ..> LockTarget
  AnswerLockReader ..> review_lock
  AnswerLockReader ..> first_lock
```

- **`LockTarget` 只有是非**，不收 `AnnotationRecordRow` 與 `RunningRun`：讀取那一側的靜態檢查（`BT/lint/test_annotation_list_readers.py`）沿著匯入找，不准碰到作答的出口與 `run_progress_reader`。這樣不必放寬那兩條
- **回合還在不在進行**：寫入時照舊用 `running_run`；讀取時用 `AnnotationTaskRow.is_running`，只看那一列已有的狀態與執行。兩邊以同一組案例逐一比對，不能有一種說法不同
- **審核的程式**：#1228 之後同一個檢查另外不准標記員的讀取用到審核的程式。`review_lock` 是唯一的例外，由名單指名這一個函式，`review_facts.py` 的其他名稱照樣擋

## 原因與先後

`first_lock` 回第一個成立的：

| 順序 | 值                 | 條件                                   | 寫入時的碼                    | 誰做的 |
| ---: | :----------------- | :------------------------------------- | :---------------------------- | :----- |
|    1 | `finalized`        | 正式標記，而且已定稿                   | `ANNOTATION_FINALIZED`        | 本單   |
|    2 | `round_closed`     | 這一次執行不再進行                     | `ANNOTATION_ROUND_CLOSED`     | #1317  |
|    3 | `in_review`        | 有人送出過審核。試標已定稿也是這一種   | `ANNOTATION_IN_REVIEW`        | 本單   |
|    4 | `submission_final` | 已送出，而他在這個任務也負責審核或管理 | `ANNOTATION_SUBMISSION_FINAL` | #1317  |

- 規格 04-02 §作答被鎖住的兩種情況：第 1 列是第 3、14 條，第 2 列先於第 3 列是第 14 條，第 3 列先於第 4 列是第 16 條
- **任務已完成**：沒有進行中的執行。正式標記已定稿的單位是 `finalized`，其他是 `round_closed`。沒有另外的原因
- 都不成立才輪到 #1317 的「已送出不能存成草稿」與「記號過期」。所以被鎖住的人不會聽到「請重新載入再合併」
- 還沒有送出過的那一筆**不問審核**：沒有單位，兩個都是否。同一筆的別的標記員審到哪裡，不在任何一個條件裡（S152）
- 以名額查，所以另一個回合、另一輪的鎖碰不到這一筆（S159）
- 問審核失敗就是 `500`，不當成沒有鎖

## 寫入時

現有的步驟不變，只有 `_lock_of` 多問一句：

| 順序 | 做什麼                                                                           | 不成立時     |
| ---: | :------------------------------------------------------------------------------- | :----------- |
|    1 | 更新並鎖住自己的成員資格；鎖自己的其他角色；`lock_slot` 鎖名額；記號屬於這個名額 | `404`        |
|    2 | 讀紀錄；確認沒有被排除、階段仍指著這一次執行                                     | `404`        |
|    3 | **已送出的才問 `review_lock`**，由 `first_lock` 排先後。先記著，還不拒絕         | —            |
|    4 | 內容相同而且要的狀態已經成立                                                     | 直接 `200`   |
|    5 | 有原因                                                                           | 上表的 `409` |
|    6 | 存成草稿、記號、寫紀錄、寫歷程、成立單位、commit                                 | 不變         |

- **回應遺失後再送一次**：上一次已經存入、內容相同，仍是 `200` 與下一筆，就算中間已經被鎖住
- **沒改過就按「送出標記」**：沒有寫入，照樣到下一筆（規格第 17 條）
- 存草稿不同：那一筆已經送出，「要的狀態」不成立，得到鎖的原因
- 任何一種拒絕都是整筆 rollback：沒有歷程事件、最後活動不變、單位不變

### 兩邊同時動

兩邊用**同一個順序**拿鎖，見 §給 #1229 的接點。

| 誰先拿到名額   | 後面那一個                                               | 結果                                  |
| :------------- | :------------------------------------------------------- | :------------------------------------ |
| 標記員改過再送 | 送出審核在名額上等；拿到後讀到的版本不是審核員看的那一版 | 標記員成立，審核不寫入（S409，#1229） |
| 送出審核       | 標記員在 `lock_slot` 等；拿到後第 3 步讀到剛成立的審核   | 審核成立，標記員得到鎖的原因（S329）  |

- **PostgreSQL**：每一句 SQL 各看當下已經確認的資料。`review_lock` 是拿到鎖之後的另一句，所以看得到等待期間成立的審核。寫進 `lock_slot` 那一句，或放在它之前，就會看不到
- **SQLite**：標記員的第一句就是寫入（更新成員資格），整筆在同一個寫入鎖裡，之後讀到的就是最新的
- **不會死結**：理由見 §每一個寫入的人怎麼上鎖。本單的寫入不多拿任何鎖
- 仲裁或裁定讓單位定稿時不拿名額的鎖。標記員剛好在那之前或之後讀到，得到「審核中」或「已定稿」，兩種都不能寫

### 每一個寫入的人怎麼上鎖

順序只有一個：**任務 → 成員資格 → 名額 → 作答紀錄 → 執行 → 審核單位 → 決策草稿與修訂**。可以跳過，不可以倒過來。下表依程式逐一對過（2026-12-28；#1228 看的是分支的 `bbfc53f50`）；「執行」是 `task_run` 那一列的鎖。

| 誰寫                           | 任務 | 成員資格                   | 名額                | 執行     | 單位                       | 草稿、修訂       | 程式                                             |
| :----------------------------- | :--- | :------------------------- | :------------------ | :------- | :------------------------- | :--------------- | :----------------------------------------------- |
| 標記員存草稿、改過再送         | —    | 1 自己的，2 自己的其他角色 | 3                   | —        | —                          | —                | `annotation_writes.py`                           |
| 標記員第一次送出               | —    | 1、2                       | 3                   | 4        | 5 新增自己的那一列，再分派 | —                | 同上，`ReviewAssignment.unit_submitted`          |
| 審核員送出審核（#1229）        | 1    | 2 自己的                   | 3 `lock_for_review` | **不拿** | 4 `lock_for_review`        | 5                | 本單的接點                                       |
| 審核員存決策草稿（#1228）      | —    | —                          | —                   | —        | 1，第一句                  | 2                | `review_drafts.py`                               |
| 背景與每日的分派（#1327）      | —    | —                          | —                   | 1        | 2 只有沒有人接手的         | —                | `review_backlog.py`、`review_hand_out.py`        |
| 停用、移除標記員               | 1    | 2 那一位                   | 3 他的全部，依 `id` | —        | —                          | —                | `members.py`、`annotation_work.py`               |
| 停用、移除審核員               | 1    | 2 那一位                   | —                   | 3        | 4 他待審的；6 沒有人接手的 | 5 那些單位的草稿 | `members.py`、`ReviewAssignment.hand_over`       |
| 加入、啟用審核員，接受邀請     | 1    | 2                          | —                   | 3        | 4 沒有人接手的             | —                | `ReviewAssignment.reviewer_available`            |
| 發布、退回草稿、結束回合、封存 | 1    | —                          | 只新增              | 只新增   | —                          | —                | `publication.py`、`lifecycle.py`、`archiving.py` |
| 重新指派與排除（#1258，規劃）  | 1    | —                          | 2                   | —        | —                          | —                | 它的 `system-design.md` §並行                    |

**為什麼不會繞成一圈**：每一個人都由左往右拿，等的東西一定排在自己手上的後面，所以不可能兩個人互相等。看起來像例外的四處：

- **存決策草稿從單位開始**：它沒有拿過前面任何一種，拿到單位之後只寫自己的草稿，也不再等前面的。它最多讓別人等一下，自己不等人
- **分派從執行開始**：拿到執行之後只碰單位。拿著單位的有送出審核與存決策草稿，兩者都不會回頭要執行，所以送出審核**不得**在 `lock_for_review` 之後鎖執行或呼叫 `ReviewAssignment`
- **停用審核員在草稿之後又碰單位**（第 5、6 步）：第 5 步碰的草稿都屬於第 4 步已經鎖住的單位。要動那些草稿的人得先拿到同一個單位，會停在單位上，手上沒有第 6 步要的東西；而拿著沒有人接手的單位的人，重查之後會被拒絕，不會去要草稿
- **送出審核寫歷程時再鎖一次名額**：`record_history` 以 `FOR UPDATE` 鎖名額，那時已經拿著單位。所以 `lock_for_review` 一開始就用同樣強度的 `FOR UPDATE`；用比較弱的，後面要升級，就變成拿著單位等名額

看不見的鎖也算進去：新增或改一列時，外鍵會在被指到的那一列拿 `KEY SHARE`。

- 指到**成員資格**的（單位的審核員、草稿、歷程、改派）：上面對成員資格都用 `FOR NO KEY UPDATE`，兩者不衝突，分派不會等正在送出的人。任何人都不得對成員資格用 `FOR UPDATE`
- 指到**名額**的（作答、歷程、單位）：都在自己已經鎖住那個名額之後才寫。草稿與修訂的外鍵指向單位，不指向名額
- 兩位標記員不會互相等名額：各自只鎖自己的一個；一次鎖好幾個的只有停用標記員，依 `id`

送出審核之後的回合完成檢查會再改回合與 IAA 的結果（`task_trial_round` → `task_trial_iaa_result`）。拿著那兩種的只有 IAA 計算，它不碰上表的任何一種，所以接在最後面。

**SQLite** 整個檔案只有一個寫入鎖，不會繞成一圈；要守住的是第一句就是寫入，之後才讀拿來判斷的東西。上表每一列的第一步都是寫入，發布與結束回合是 `lock_task`。

## 給 #1229 的接點

`TK/service/review_facts.py` 加 `lock_for_review(db, task_id, assignment_id)`：先鎖名額，再以現有的 `lock_unit` 鎖單位，回鎖住之後的那一列單位；沒有單位時是 `None`。

- `ReviewUnitRepository.lock_slot` 以 `FOR UPDATE` 鎖名額，和標記員、歷程用同一種強度，之後不必升級。SQLite 忽略它；那裡第 2 步的 `lock_task` 已經是寫入，`lock_unit` 也是寫入，所以 **`lock_for_review` 要在鎖住任務之後才呼叫**
- 沒有鎖名額就呼叫 `lock_unit` 的，只能是存決策草稿（#1228）。它不改能不能鎖，所以不必和標記員排隊

#1229 送出審核時照這個順序：

|     | 做什麼                                                                                                                                                                                         |
| --: | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
|   1 | 所有的拒絕先以只讀決定，再開寫入的交易（#1228 的做法）                                                                                                                                         |
|   2 | 鎖任務（`ClosingActionRunner` 已經這樣做，也是 SQLite 上的第一句寫入）→ 自己的成員資格（`FOR NO KEY UPDATE`）                                                                                  |
|   3 | **`lock_for_review`**。`None` 就是沒有可以審的單位                                                                                                                                             |
|   4 | 鎖住之後的**另一句**讀受審的答案（#1228 的 `submitted_record`），以 `review_revision` 比對審核員看到的那一版；不同就不寫入（S409）                                                             |
|   5 | 修訂、`review_version`、`reviewed_at`，全部通過時的 `settled_at`，在**同一個交易**。先寫一半的話，正式標記會先看到「審核中」再跳成「已定稿」                                                   |
|   6 | **不改 `annotation_record`**：不動版本、時間與狀態，否則標記員看得出審核的時刻                                                                                                                 |
|   7 | 以 `record_history` 寫歷程。**拿到單位之後不再鎖執行、任務或成員資格，也不呼叫 `ReviewAssignment`**                                                                                            |
|   8 | 把 `BT/support/review_units.py` 的 `send_review` 換成真的送出審核，重跑本單的 S148、S150、S152、S153、S155、S156、S329、S402、S411 與 `IT/test_annotation_answer_lock_race.py`，再加下面的並行 |

**#1229 要加的並行**，PostgreSQL、兩條真的連線、兩種先後、每一則有時限：

| 送出審核和誰同時                           | 要證明                                                         |
| :----------------------------------------- | :------------------------------------------------------------- |
| 同一個單位存決策草稿（第一次存、改過再存） | 不卡死；審核成立之後草稿被拒絕，沒有留下新的草稿               |
| 同一位審核員存**另一個**單位的草稿         | 不必等                                                         |
| 背景的分派，與別人第一次送出時的分派       | 不卡死；送出審核的單位不換人，沒有人接手的照樣分出去           |
| 停用、移除這一位審核員                     | 不卡死；停用在先時審核不寫入、單位已換人；審核在先時單位留給他 |
| 停用、移除那一位標記員                     | 不卡死；名額與已送出的作答都留著                               |
| 加入另一位審核員                           | 不卡死；已送出審核的單位不換人                                 |

另外：`lock_task` 會更新任務的時間，而標記員的任務卡片照它排先後。送出審核之後標記員的卡片會不會因此換位置、要不要寫回原值，由 #1229 決定並驗。

#1350、#1259 讓單位定稿時只要寫 `settled_at`，不必呼叫本單的任何東西。

## 打開一筆時

`getAnnotationWorkspaceItem` 在同一個 `read_snapshot` 裡經 `own_answer` 以同樣的規則算一次，不鎖。值是 `finalized`、`round_closed`、`in_review` 或 `null`；`submission_final` 不放進來，它已經由 `changeableAfterSubmission` 說。

- 已送出的那一筆多一句以主鍵找的查詢；還沒送出的不多
- 只是給畫面看的。真的能不能寫永遠由寫入時決定
- 外框、左欄與標記清單都不加任何東西

## 標記員看得出什麼

| 不得看出                 | 怎麼成立                                                                               |
| :----------------------- | :------------------------------------------------------------------------------------- |
| 是誰、什麼時候、第幾次   | `review_lock` 只給兩個是非；`first_lock` 只給一個值。沒有欄位，訊息是固定的字          |
| 試標的結果               | 全部通過、有爭議、仲裁中、已定稿都是 `in_review`，同一個碼、同一句                     |
| 有沒有審核員、是不是在審 | 送出審核之前，沒有審核員、還沒指派、已經指派、換過人、存了決策草稿，`lock` 都是 `null` |
| 從別的欄位推出來         | 審核不改標記紀錄，所以修訂記號、`savedAt` 與作答都不變                                 |

正式標記看到「審核中」就推得出有一項沒通過：規格接受（04-02 Q94）。

## 關鍵情境

### Scenario: 開著頁面時被鎖住會說明

```mermaid
sequenceDiagram
  participant Client
  participant S as AnnotationWriteService
  participant L as AnswerLockReader
  participant DB
  participant V as 送出審核（#1229）
  V->>DB: lock_for_review：名額、單位；寫入審核
  Client->>S: 送出改過的作答
  S->>DB: 自己的成員資格；lock_slot
  Note over S,DB: 在這裡等
  V->>DB: COMMIT
  DB-->>S: 名額
  S->>DB: 讀紀錄：已送出，內容不同
  S->>L: reason
  L->>DB: review_lock：另一句 SELECT，看得到剛確認的
  L-->>S: in_review，正式標記已定稿時是 finalized
  S->>DB: ROLLBACK
  S-->>Client: 409 ANNOTATION_IN_REVIEW
  Client->>S: 重讀那一筆
  S-->>Client: 200：已送出的那一份，lock 是 in_review
```

### Scenario: 審核中會鎖住

S148、S155 只差 `lock` 的值是 `finalized`；S402 是 `round_closed`。

```mermaid
sequenceDiagram
  participant Client
  participant S as AnnotationWorkspaceService
  participant O as own_answer
  participant L as AnswerLockReader
  participant DB
  Client->>S: GET 那一筆
  S->>DB: 任務、名額
  S->>O: 自己的作答
  O->>DB: 紀錄、自己的其他角色
  O->>L: reason
  opt 已送出
    L->>DB: 兩個是非
  end
  L-->>O: 一個原因或沒有
  S-->>Client: 200：answer.lock
```

### Scenario: 打開審核不會鎖住標記員

```mermaid
sequenceDiagram
  participant Client
  participant S as AnnotationWriteService
  participant L as AnswerLockReader
  participant DB
  Note over DB: 單位待審，審核員存了決策草稿
  Client->>S: 改過再送
  S->>L: reason
  L->>DB: 沒有人送出過審核
  Note over L,DB: 沒有讀決策草稿
  L-->>S: 沒有
  S->>DB: 寫入，COMMIT
  S-->>Client: 200，和沒有決策草稿時相同
```

## 測試

整合測試用真的路由與兩種資料庫。

| 驗什麼                                                                                                                                                                                                       | 檔案                                                         |
| :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------- |
| 先後：五個是非與兩個階段的每一種組合，恰好一個結果；試標永遠不會得到 `finalized`                                                                                                                             | `BT/unit/task/test_answer_lock.py`                           |
| 回合在不在進行：每一種任務狀態乘每一種週期，`is_running` 和 `running_run` 說的相同                                                                                                                           | `BT/unit/task/test_run_in_progress.py`                       |
| 打開與寫入的每一種狀態；退回草稿後同一筆又派給他；兼任的人之後被審；任務已完成                                                                                                                               | `IT/test_annotation_answer_lock.py`                          |
| 每一種拒絕之後，紀錄、歷程、單位、成員資格與名額逐欄不變                                                                                                                                                     | 同上，用現有的 `BT/support/annotation_writes.py` 的 `stored` |
| 同時：兩種先後，兩種資料庫都是兩條真的連線；SQLite 用磁碟上的檔案。自己審自己標的那一筆也做                                                                                                                  | `IT/test_annotation_answer_lock_race.py`                     |
| **不外洩**：只差審核員、時間、次數、決策、理由、修正值與定稿沒有；沒有審核員、還沒指派、換過人、有決策草稿。讀題目、外框、左欄、清單與每一種拒絕逐字相同，本文、標頭與紀錄檔找不到記號；另有一定要失敗的反例 | `IT/test_annotation_answer_lock_isolation.py`                |
| `answer.lock` 的值與欄位名單                                                                                                                                                                                 | `BT/unit/task/test_annotation_workspace_schemas.py`          |

審核以 `BT/support/review_units.py` 準備：現有的 `review_unit` 直接留下結果；並行測試用新的 `send_review`，它照 §給 #1229 的接點 的**第 2 到 7 步**寫：`lock_task`、審核員自己的成員資格、`lock_for_review`、另一句讀受審的答案並比對版本、修訂與單位、`record_history`，一次 commit。只有第 1 步的拒絕與回合的完成檢查不做。

`TK/service/answer_lock.py` 與 `TK/answer_lock_rules.py` 加進 `critical-coverage.json` 的 `answer-isolation`。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`

| 節                              | 異動 | 摘要                                                                 |
| :------------------------------ | :--- | :------------------------------------------------------------------- |
| §審核開始後的作答鎖定（規劃中） | 修改 | 四種原因的先後、什麼時候問、送出審核的接點、時序圖                   |
| §已知限制                       | 修改 | 實作時校正「標記作業的鎖順序只靠約定」：送出審核經 `lock_for_review` |
| §決策紀錄                       | 新增 | 一列                                                                 |

`error-codes.mdx`、`endpoint-authorization.mdx` 的異動見 `api-contract.md`。

## 資料模型異動

本次無資料模型異動。

## 給使用者的介面說明

本次無共用元件異動（`app/core/` 不改）。

## 權限檢查點

角色、權限鍵與 `404`、`403` 的順序都不變（#1317）：標記員，只限自己的那一筆，PRD「04 標記清單與標記工作區（產出標記）」`R/C/E (o)`。本單只讓能寫的時候變少。

## 待決

沒有。分析的六題已由規格 04-02 Q94 到 Q96 與 `clarification.md` 定案。
