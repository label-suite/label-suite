# System Design

本文件是 change `annotation-submission`（issue #1317）的後端設計，脈絡基準是同目錄的 `system-analysis.md`；它的九題照建議決定，其中八題是規格 04-02 Q75 到 Q82（[#1321](https://github.com/label-suite/label-suite/issues/1321)），下文的「決定 n」依序對到它們。欄位與錯誤的全文在 `api-contract.md`，畫面在 `ui-design.md`。

這是預先規劃，還沒有程式。本單接在 #774（歷程）、#1279（工作區）、#778（作答）之後，不等 #1280；它們實作後改了名稱就跟著改。

用詞：**名額**是一筆指派（`task_annotation_assignment` 的一列）；**紀錄**是那個名額裡沒有放棄的那一份 `annotation_record`；**修訂記號**是瀏覽器讀到時拿到、寫入時原樣送回的字串。

## 決定

| #   | 決定                                                                                               | 沒選的做法                                       | 這樣做的代價                                                                                                                         |
| :-- | :------------------------------------------------------------------------------------------------- | :----------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------- |
| B1  | **兩個寫入端點**：`updateAnnotationDraft`、`updateAnnotationSubmission`，後面是同一個 service 方法 | 一個端點加 `action` 欄位                         | 多一個路由。換到兩者的回應與拒絕各自寫得清楚：只有送出會說下一筆，只有存草稿會被「已送出」擋下                                       |
| B2  | 每次送**整筆作答**，用 `PUT`                                                                       | 只送改過的輸出類型                               | 請求比較大。換到平台一次判斷完不完整，也沒有「兩次各存一半」                                                                         |
| B3  | 自己那一份作答加在既有的 `getAnnotationWorkspaceItem`，不另開讀取                                  | 另開讀草稿的端點                                 | 題目的回應再大一點。換到題目、預填與草稿讀自同一個時間點，畫面知道該用哪一個                                                         |
| B4  | 重送靠**比內容**，不收 `Idempotency-Key`、不加表                                                   | 存請求的識別                                     | 每次寫入多比一次整筆內容。換到兩個分頁、連按兩次與回應遺失走同一條規則                                                               |
| B5  | 修訂記號包含**哪一個名額、哪一份紀錄、第幾版**                                                     | 只送版本數字                                     | 對瀏覽器是看不懂的字串。只用數字時，退回草稿後新的一輪又派到同一筆、或作業退回後重新派回來，舊分頁的「第 1 版」會撞上新的「第 1 版」 |
| B6  | 交易從**更新自己的成員資格**開始，再鎖名額，不鎖任務                                               | 先鎖任務                                         | 見[§一次寫入的順序](#一次寫入的順序)。換到標記員之間不互相等待，也不和收尾動作互相等待                                               |
| B7  | 檢查作答在上鎖**之前**做：設定與題目都凍結，上鎖之後不會變                                         | 全部在交易裡                                     | 通過檢查後才發現不是自己的，會白算一次。換到 SQLite 的寫入鎖只拿很短                                                                 |
| B8  | 「這一份現在能不能改」只有 `AnswerLockReader` 一處回答                                             | 寫入時各自判斷                                   | #1319 只換它的內容，存與送不動                                                                                                       |
| B9  | 送出後只回**下一筆的識別碼**，筆數與位置由外框重讀                                                 | 回應一起帶位置、筆數                             | 多一個請求，而那個請求本來就要發（進度要更新）。換到算位置的整份掃描不在拿著寫入鎖的時候做                                           |
| B10 | 耗時不合理時記成「未知」，不拒絕                                                                   | 回 `422`                                         | 壞掉的瀏覽器時鐘看不出來，只留在 log 的計數。規格要的是不擋作答                                                                      |
| B11 | 也負責審核或管理的人，送出後不能再改；由**成員資格現有的狀態與時間**判斷，不加欄位                 | 送出時記下「他另有角色」；或記下角色的每一段期間 | 「送出前先停用、送出後才移除」的人會被多鎖住（clarification Q3 接受）。換到不加表、不加欄位，已經存在的成員資格也適用                |

## 分層與類別

除了標明的檔案，都在 `backend/app/modules/task/`。

| 層         | 檔案                                                               | 狀態 | 做什麼                                                                                                                                                                                                    |
| :--------- | :----------------------------------------------------------------- | :--- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Router     | `router/annotation_writes.py`                                      | 新增 | 兩個 `PUT`；授權用 #1279 的 `WORKSPACE_GRANT`；讀 body 有上限                                                                                                                                             |
| Schemas    | `schemas/annotation_answers.py`                                    | 新增 | 請求、讀回的作答、五種形狀的聯集                                                                                                                                                                          |
| Schemas    | `schemas/annotation_workspace.py`（#1279）                         | 修改 | 題目多 `answer`                                                                                                                                                                                           |
| Service    | `service/annotation_writes.py`                                     | 新增 | `AnnotationWriteService.write`，擁有交易                                                                                                                                                                  |
| Service    | `service/answer_lock.py`                                           | 新增 | `AnswerLockReader`：這一份為什麼不能改。純函式 `final_by_role`（另一個角色讓它定下來了嗎）另放 `answer_lock_rules.py`，讀題目用它時才不會連到整輪的進度                                                   |
| Service    | `service/members.py`（既有）                                       | 修改 | 停用與移除改成鎖住那一列成員資格之後才讀時鐘，見[§也負責審核或管理的人](#也負責審核或管理的人)                                                                                                            |
| Service    | `service/annotation_events.py`                                     | 新增 | `after_all_submitted`，#740 的接點；現在只記一行 log                                                                                                                                                      |
| Service    | `service/annotation_workspace.py`（#1279、#778）                   | 修改 | 題目加讀自己的紀錄，只經新的 `service/own_answer.py`：它是標記清單與工作區背後唯一能碰作答的檔案，裡面用既有的 `current_record`。`BT/lint/test_annotation_list_readers.py` 比照 `DATASET_DOOR` 加一個例外 |
| 純函式     | `answer_check.py`                                                  | 新增 | 對照設定與題目的檢查；整合的連帶；整理成要存的樣子                                                                                                                                                        |
| 純函式     | `answer_revision.py`                                               | 新增 | 修訂記號的組與拆                                                                                                                                                                                          |
| 純函式     | `work_timing.py`                                                   | 新增 | 起算時間與耗時合不合理                                                                                                                                                                                    |
| Repository | `repository/annotation_work.py`                                    | 修改 | 加 `touch_membership`、`lock_slot`、`write_record`                                                                                                                                                        |
| Repository | `repository/memberships.py`、`repository/member_writes.py`（既有） | 修改 | 前者加 `other_roles`；後者加 `lock_member`                                                                                                                                                                |
| Repository | `repository/annotator_share.py`（#773、#1279）                     | 修改 | 加 `next_unsubmitted`                                                                                                                                                                                     |
| 設定       | `output_types.json`、`output_types.py`                             | 修改 | `answer_rules` 補本單要的項目，見[§怎麼不寫輸出類型的名稱](#怎麼不寫輸出類型的名稱)                                                                                                                       |
| 錯誤       | `errors.py`、`service/problems.py`                                 | 修改 | 六個錯誤碼與規則代碼的固定句子                                                                                                                                                                            |
| 前端容器   | `frontend/nginx.conf`                                              | 修改 | 兩個路徑的 body 上限 6m；不改的話，超過 1 MiB 會先被 nginx 以 HTML 擋下                                                                                                                                   |

**沿用**：#774 的 `record_history` 與 `answer_values.py`；#778 的 `workspace_outputs`（設定完不完整、能不能無法判定）與 `ItemTextReader.answering`（題目的文字）；#1147 的 `running_run`；`current_record`；`read_snapshot`；`problem_details`。

**新增前搜過什麼**：`main` 沒有寫 `annotation_record` 的程式，只有停用時的作廢。`read_json_body` 的上限與錯誤是設定分頁專用的，本單把上限與錯誤類別改成它的參數，不另寫一份。`schemas/settings.py` 的 `Revision` 上限是 64 個字元，裝不下兩個識別碼，修訂記號另定上限 128。`app/core/` 不加東西。沒有新的跨模組呼叫，不加 `ignore_imports`。

```mermaid
classDiagram
  direction LR
  class update_annotation_draft {
    <<router>>
  }
  class update_annotation_submission {
    <<router>>
  }
  class AnnotationWriteService {
    <<service，新增>>
    +write(grant AccessGrant, run_type RunType, item_id str, body AnnotationWriteRequest, action WriteAction) WriteOutcome
  }
  class AnswerLockReader {
    <<service，新增>>
    +reason(target AnswerTarget, running RunningRun | None, record AnnotationRecordRow | None, others Sequence~OtherRole~) AnswerLock | None
  }
  class AnswerTarget {
    <<value object，新增>>
    +assignment_id UUID
    +run_id UUID
    +run_type RunType
  }
  class final_by_role {
    <<純函式，新增>>
    +final_by_role(others Sequence~OtherRole~, submitted_at datetime | None) bool
  }
  class TaskMembershipRepository {
    <<repository，既有，修改>>
    +other_roles(task_id UUID, user_id UUID, *, for_update bool) list~OtherRole~
  }
  class OtherRole {
    <<value object，新增>>
    +status str
    +changed_at datetime
  }
  class answer_check {
    <<純函式，新增>>
    +check_answer(sent Sequence~SentOutput~, rules AnswerRules, item AnsweringContent, *, draft bool) CheckedAnswer
  }
  class answer_values {
    <<純函式，#774>>
    +check_answer_payload(payload, catalog, *, draft, bypass_reason_required, empty_lists_allowed, expected_dimensions, expected_outputs) tuple~AnswerProblem~
    +dimension_names(config) Mapping~str, tuple~
  }
  class work_timing {
    <<純函式，新增>>
    +work_timing(started_at datetime, lead_time_ms int | None, now datetime) WorkTiming
  }
  class answer_revision {
    <<純函式，新增>>
    +encode(assignment_id UUID, record_id UUID | None, version int) str
    +decode(revision str) AnswerRevision
  }
  class AnnotationWorkRepository {
    <<repository，修改>>
    +touch_membership(task_id UUID, user_id UUID, role TaskRole, at datetime) UUID | None
    +lock_slot(task_id UUID, run_id UUID, item_id UUID, membership_id UUID) LockedSlot | None
    +current_record(task_id, run_id, assignment_id, membership_id) AnnotationRecordRow | None
    +write_record(slot LockedSlot, before AnnotationRecordRow | None, values RecordValues) AnnotationRecordRow
  }
  class AnnotatorShareRepository {
    <<repository，修改>>
    +next_unsubmitted(share ShareKey, after_item UUID) UUID | None
  }
  class ItemTextReader {
    <<service，沿用 #778>>
    +answering(config, version_id UUID, item_id UUID) AnsweringContent
  }
  class record_history {
    <<service，沿用 #774>>
  }
  class after_all_submitted {
    <<service，新增>>
  }
  class AnnotationRecord {
    <<model>>
    +id UUID
    +assignment_id UUID
    +author_membership_id UUID
    +answer_payload dict
    +version int
    +status str
    +saved_at datetime
    +submitted_at datetime | None
  }
  update_annotation_draft --> AnnotationWriteService
  update_annotation_submission --> AnnotationWriteService
  AnnotationWriteService --> ItemTextReader
  AnnotationWriteService ..> answer_check
  answer_check ..> answer_values
  AnnotationWriteService ..> work_timing
  AnnotationWriteService ..> answer_revision
  AnnotationWriteService --> AnswerLockReader
  AnnotationWriteService --> TaskMembershipRepository
  AnswerLockReader ..> final_by_role
  AnswerLockReader ..> AnswerTarget
  final_by_role ..> OtherRole
  TaskMembershipRepository ..> OtherRole
  AnnotationWriteService --> AnnotationWorkRepository
  AnnotationWriteService --> AnnotatorShareRepository
  AnnotationWriteService --> record_history
  AnnotationWriteService ..> after_all_submitted : commit 之後
  AnnotationWorkRepository --> AnnotationRecord
```

## 一次寫入的順序

### 交易之前

| 順序 | 做什麼                                                               | 不成立時            |
| ---: | :------------------------------------------------------------------- | :------------------ |
|    1 | 授權：登入、作用角色是標記員、任務看得到、那一格開著（#1279 同一套） | `401`、`404`、`403` |
|    2 | 讀 body，最多 5 MiB；形狀、未知欄位、NUL                             | `413`、`422`        |
|    3 | 那一筆在自己目前那一份裡；取得凍結的設定與資料集版本                 | `404`               |
|    4 | 檢查作答，見[§檢查什麼](#檢查什麼)                                   | `400`               |

第 3 步在第 4 步之前，所以不是自己的那一筆，不論送什麼都是同一個 `404`，不會先聽到它的內容錯在哪裡。第 4 步在另一個執行緒做，不擋其他請求；做完結束讀取用的交易，寫入另開一個。

### 交易裡

每一步都是新的一句 SQL，等鎖期間別人確認的寫入都看得到。**不把別張表的條件和 `FOR UPDATE` 寫在同一句**：PostgreSQL 等到鎖之後只重讀被鎖的那一列，同一句裡的 `NOT EXISTS` 仍照等待之前的快照，會漏看剛確認的排除。所以第 6 步只鎖名額、比受派者，第 6a 步再問別張表；做法和理由同 `repository/member_writes.py` 的 `lock_task`。第 5 步的「任務沒有封存」也一樣，拿到列鎖之後再確認一次。

| 順序 | 做什麼                                                                                                                                                 | 不成立時                                  |
| ---: | :----------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------- |
|    5 | `UPDATE task_membership SET last_activity_at`，條件是登入者、標記員、有效、任務沒有封存；拿到列鎖。`updated_at` 明白寫回原值，那一欄只記狀態什麼時候變 | 沒有更新到列：`404`                       |
|   5a | 鎖住並讀這個人在這個任務的**審核員與專案負責人**成員資格（`other_roles`，依 `id`，`FOR NO KEY UPDATE`）。之後才讀時鐘，紀錄與歷程都用這個 `now`        | —                                         |
|    6 | 鎖名額：`SELECT … FOR UPDATE`，條件只有名額自己的欄位：那一次執行、那一筆、受派者是自己                                                                | `404`                                     |
|   6a | **鎖到之後另一句**：這一筆有沒有被排除（`task_annotation_exclusion`）、目前的執行是不是仍是第 6 步的那一次                                             | `404`                                     |
|    7 | 修訂記號的名額和鎖到的不同（同一筆在新的一輪又派給他）                                                                                                 | `404`，和不是他的相同（Q8、Q9）           |
|    8 | 讀紀錄。內容相同、而且要的狀態已經成立：rollback，回原本的結果                                                                                         | 直接 `200`，見[§重送與版本](#重送與版本)  |
|    9 | `AnswerLockReader`：這一次執行還在進行嗎                                                                                                               | `409 ANNOTATION_ROUND_CLOSED`             |
|   9a | 同一個 `AnswerLockReader`：紀錄已送出，而且第 5a 步讀到的角色讓它定下來了；存草稿與送出都一樣                                                          | `409 ANNOTATION_SUBMISSION_FINAL`         |
|   10 | 存草稿而紀錄已送出                                                                                                                                     | `409 ANNOTATION_ALREADY_SUBMITTED`        |
|   11 | 修訂記號和紀錄不同                                                                                                                                     | `409 ANNOTATION_VERSION_CONFLICT`         |
|   12 | 寫紀錄，再 `record_history`                                                                                                                            | 例外：整筆 rollback                       |
|   13 | commit                                                                                                                                                 | 結果不明，見下方                          |
|   14 | 送出時找下一筆還沒送出的，不拿著鎖（量過之後改到 commit 之後，見 T2）                                                                                  | `500`；作答已存好，同內容再送一次就會再找 |

**第 12 步與第 13 步之間**，在同一個交易裡，是 #1327 第一次送出時分派審核單位的地方：紀錄與歷程已經寫好、還沒 commit，順序接在既有的鎖後面。本單不為它建任何東西，只保證步驟的先後；所以也不假設歷程是交易裡最後一個寫入。

任何一步不成立都 rollback，所以沒有紀錄、沒有事件，最後活動也不變。第 14 步之後才呼叫 `after_all_submitted`，至少說一次：第一次送出，或同內容再送而沒有剩下的；它出錯只記 log。

- **不會死結**：順序是 `task_membership`（自己的標記員那一列，再依 `id` 其他角色）→ 名額 → 紀錄 → 歷程，和既有的全域順序相同，只是跳過 `task`。停用成員是 `task` → 成員資格 → 名額；排除（#1258）是 `task` → 名額；收尾動作是 `task` → 名額。沒有人拿著名額去等成員資格或任務。寫入的外鍵只指向名額、成員資格與登入紀錄，不碰 `task` 那一列。
- **成員資格的鎖不擋外鍵**：第 5a 步與 `lock_member` 用 `FOR NO KEY UPDATE`（SQLAlchemy 的 `with_for_update(key_share=True)`），不用 `FOR UPDATE`。別的交易新增或改一列、外鍵指向這個成員時，PostgreSQL 會在他那一列拿 `FOR KEY SHARE`；它和 `FOR UPDATE` 互斥，和 `FOR NO KEY UPDATE` 不互斥。不這樣的話，兼任審核員的人送出自己的標記，會和「正把單位指派給他」的人（#1327）互相等成死結。停用與移除是一般的 `UPDATE`，仍然互相擋得住。第 5 步的 `UPDATE` 不改鍵，本來就是這一種鎖。
- **名額的鎖維持 `FOR UPDATE`**：和既有的交接、#774 的 `lock_units` 相同。#1327 的分派只改單位的審核員那一欄，不會檢查別人名額的外鍵；拿著後面幾層的鎖時，沒有人回頭等名額。SQLite 沒有列鎖，兩種都沒有差別。
- **和停用同時發生**：兩邊都要成員資格那一列。送出先拿到：成立，停用時名額已經送出，保留。停用先拿到：第 5 步更新不到列。只有這兩種結果。
- **不鎖任務為什麼安全**：和 #1147 說的相同。還沒 commit 的送出在完成檢查眼裡是「還沒送出」，不會提早轉換。重新送出不改變任何一個計數，因為那個名額本來就算「已送出」。退回草稿剛好在第 9 步之後確認時，等於送出在先、退回在後，那一輪照樣關掉。
- **SQLite**：第一句就是寫入，之後整筆在同一個寫入鎖裡。等不到鎖是既有的 `500`，畫面當成「沒有確認存入」，再按一次即可。

## 重送與版本

| 平台現在存的                   | 送來的                     | 結果                                                 |
| :----------------------------- | :------------------------- | :--------------------------------------------------- |
| 沒有紀錄                       | 存草稿                     | 新增，第 1 版，已儲存。只有預填、還沒改過也寫        |
| 沒有紀錄                       | 送出                       | 新增，第 1 版，已送出                                |
| 已儲存                         | 存草稿，內容相同           | **不寫**：版本、時間都不變，回原本的結果（決定 6）   |
| 已儲存                         | 存草稿，內容不同，記號相符 | 更新，版本加一                                       |
| 已儲存                         | 送出，記號相符，或內容相同 | 更新成已送出，版本加一                               |
| 已送出                         | 送出，內容相同             | **不寫**，回原本的結果。連按兩次、回應遺失都是這一種 |
| 已送出                         | 送出，內容不同，記號相符   | 更新，版本加一，再留一筆「已送出」（決定 1）         |
| 已送出，而且他也負責審核或管理 | 存草稿，或送出不同的內容   | `409 ANNOTATION_SUBMISSION_FINAL`，不看記號          |
| 已送出                         | 存草稿，不論內容           | `409 ANNOTATION_ALREADY_SUBMITTED`                   |
| 任何一種                       | 內容不同，記號不符         | `409 ANNOTATION_VERSION_CONFLICT`                    |

- **內容相同時不看記號**：沒有東西會被蓋掉。比的是整理過、照設定排好的整筆，不是請求的位元組。
- **第一次還沒有紀錄時**兩個請求同時到：後到的等第 6 步，再讀到前一個寫的紀錄，走同一張表。部分唯一索引是第二道。
- **回應遺失之後又改了內容**：記號已經舊了，會得到版本衝突，但那個「較新的版本」其實是他自己剛才存進去的。畫面在一次不確定的失敗之後，下次寫入之前先重讀那一筆：存著的和上次送的相同，就採用新的記號再送，所以**再按一次不會被當成版本衝突**（04-02 §儲存草稿與提交 第 13 條、S407）；不同才是真的衝突。內容沒再改過時，不重讀也一樣，因為內容相同就不看記號。平台不必記住請求。

### 也負責審核或管理的人

規格 04-02 §儲存草稿與提交 第 14 條、Q83：從**第一次送出到現在**，在這個任務有過啟用中的審核員或專案負責人角色的人，那一筆就定下來了。

**一句查詢**：`task_membership` 裡同一個任務、同一個帳號、角色不是標記員、狀態不是邀請中的那幾列，只取狀態與 `updated_at`（那一欄就是「狀態最後一次改變的時間」）。`final_by_role(others, submitted_at)`：

| 那一列                                         | 已經送出                     | 還沒送出（`submitted_at` 是空的） |
| :--------------------------------------------- | :--------------------------- | :-------------------------------- |
| 啟用中                                         | 定下來                       | 送出之後會定下來                  |
| 停用或移除，`updated_at` 不早於 `submitted_at` | 定下來：送出那一刻還是啟用中 | —                                 |
| 停用或移除，`updated_at` 早於 `submitted_at`   | 不算（S396 (5)）             | 不算（S413 (3)）                  |
| 沒有這種列                                     | 不算                         | 不算                              |

- **接受的誤差**：送出前就停用、送出後才移除的那一列，時間是移除的那一次，會被當成送出後才結束而多鎖住。只會多鎖，不會少鎖。
- **放在第 9a 步**：第 8 步之後，所以內容相同的重送仍是成功（S414 (2)）；第 9 步之後，因為回合結束的那一句優先；第 10、11 步之前，所以他存草稿、記號過期時都得到這一個碼，不會叫他重新載入合併。
- **時間要可以比**。角色與送出各自讀時鐘，先後要和鎖的先後相同，否則「送出時還是啟用中」會被看成「早就停用」：
  - 送出這一邊在鎖住自己的其他角色**之後**才讀 `now`，`submitted_at` 用它
  - 停用與移除這一邊，`TaskMemberService` 現在在鎖之前就讀時鐘。改成鎖住任務、再以 `lock_member` 鎖住那一列**之後**重讀一次，寫進 `updated_at` 與交接處理器；SQLite 的 `lock_task` 已經拿著寫入鎖，同一個寫法就對
- **`last_activity_at` 的更新不得動到 `updated_at`**。model 的 `onupdate` 會自動帶上，所以要明白寫回原值；#1229 更新審核員的最後活動時也一樣，否則這個判斷會壞掉。

| 同時發生                     | 先完成的 | 結果                                                |
| :--------------------------- | :------- | :-------------------------------------------------- |
| 加上審核員角色，與第一次送出 | 不論誰先 | 送出成立；那一筆之後不能再改                        |
| 加上角色，與改過再送         | 送出先   | 改過的成立，兩筆「已送出」；角色加上之後不能再改    |
|                              | 角色先   | `409 ANNOTATION_SUBMISSION_FINAL`，存著的不變       |
| 停用審核員角色，與第一次送出 | 送出先   | 停用等著他那一列，時間晚於送出：不能再改            |
|                              | 停用先   | 送出等著，`submitted_at` 晚於停用：可以照一般規則改 |

加上角色是新增一列，沒有東西可以先鎖；改過再送時它還沒確認，就等於送出在先。

**不說別人的事**：錯誤只有一個碼與「這一筆已經送出，不能再改」；讀題目只給一個布林，來源只有他自己的成員資格。不說是哪一個角色、什麼時候，也不說有沒有人作答或審核。畫面的那兩句由前端寫。

### 已送出的再送一次

| 項目           | 怎麼變                                                               |
| :------------- | :------------------------------------------------------------------- |
| 紀錄           | 同一列，`id` 不變；`version` 加一；`answer_payload`、`saved_at` 更新 |
| `submitted_at` | **維持第一次**，所以「今日完成」不會多一筆                           |
| 狀態           | 一直是已送出，審核單位從頭到尾都在，剩餘數不變                       |
| 歷程           | 多一筆「已送出」，時間是這一次，快照是這一次的整筆作答               |
| 畫面的時間     | `savedAt`，最近一次寫入                                              |

**#1229 要比的**：審核員打開時拿到受審那一份的紀錄識別與 `version`；送出審核時，在 `ClosingActionRunner` 的 `write` 裡鎖住名額，紀錄的識別與版本和他看到的相同才成立，不同就拒絕。兩邊都要那個名額的鎖，所以只有先完成的成立：審核先成立，標記員在第 9 步被擋（#1319 讓 `AnswerLockReader` 看審核紀錄）；標記員先成立，審核員的版本不符。#1229 要把看到的版本存在審核的修訂裡。#1228 的審核草稿也要記下版本，標記員重送之後那份草稿對的是舊答案。

## 檢查什麼

瀏覽器先查，平台用同樣的規則再查一次。兩邊跑同一份案例檔 `backend/tests/contracts/answer_check_cases.json`：一例給設定片段、題目的各段文字、整筆作答、存草稿或送出，期望的錯誤代碼與位置。前端的 `answer-check.ts`（#778）讀同一份。

`check_answer` 依序做，**全部錯誤一次回**，不遇到第一個就停；只有第 1 步不成立時，後面沒有東西可以對照，只回那一個：

| 順序 | 檢查                                                                                                | 存草稿                                                                   | 送出                                                                      | 規則代碼                                                                                               |
| ---: | :-------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------- | :------------------------------------------------------------------------ | :----------------------------------------------------------------------------------------------------- |
|    1 | 設定完整（`workspace_outputs` 有內容）                                                              | 擋                                                                       | 擋                                                                        | `settings_incomplete`                                                                                  |
|    2 | 設定的每一種輸出類型恰好一筆、順序相同、沒有多的：**由第 4 步一起查**（`expected_outputs`），不另寫 | 擋                                                                       | 擋                                                                        | 少了或順序不同是 `invalid_shape`，重複是 `duplicate`，多的是 `unknown_option`                          |
|    3 | 整合的連帶，見下方                                                                                  | —                                                                        | —                                                                         | —                                                                                                      |
|    4 | **整份作答的形狀與完不完整**：呼叫 #774 的 `check_answer_payload`，不另寫一份                       | `draft=True`、`bypass_reason_required=False`、`empty_lists_allowed=True` | `draft=False`、`bypass_reason_required=True`、`empty_lists_allowed=False` | `invalid_shape`、`duplicate`、`unknown_option`（設定沒有的維度）、`required`、`bypass_reason_required` |
|    5 | 沒有允許的「無法判定」                                                                              | 擋                                                                       | 擋                                                                        | `bypass_not_allowed`                                                                                   |
|    6 | 標籤、路徑、關係類型在設定裡；不超過設定的最多可選                                                  | 擋                                                                       | 擋                                                                        | `unknown_option`、`too_many`                                                                           |
|    7 | 分數在範圍內。不看級距，3.4 原樣收                                                                  | 擋                                                                       | 擋                                                                        | `out_of_range`                                                                                         |
|    8 | 字數：自由文本照設定，理由 500 字，以碼位計                                                         | 擋                                                                       | 擋                                                                        | `too_long`                                                                                             |
|    9 | 位置：段落存在、沒有超出那一段、文字和那一段相同                                                    | 擋                                                                       | 擋                                                                        | `segment_missing`、`out_of_text`、`text_mismatch`                                                      |
|   10 | 範圍不相交，除非設定允許                                                                            | 擋                                                                       | 擋                                                                        | `overlap`                                                                                              |
|   11 | 項目對的每一段都有內容                                                                              | 可以                                                                     | 擋                                                                        | `input_missing`                                                                                        |
|   12 | 輸入是對話串、又要圈選位置的那幾種（#1318 之前）                                                    | 有內容就擋；空的可以                                                     | 擋，勾無法判定也擋                                                        | `not_answerable_yet`                                                                                   |

- 第 4 步的 `expected_dimensions` 是 `dimension_names(config)`，`expected_outputs` 是設定的 `outputs`（#774 的歷程以同樣的條件再查一次快照）。請求的順序就是設定的順序，所以存的時候不必重排，位置也對得上。
- 存進去的文字不能有 NUL，`jsonb` 收不下：`request_body.py` 的 `_FIELDS` 要加 `outputs`，`validated_body` 才會查到作答裡面。單獨的代理字元在解析 JSON 時就被拒絕，兩種都是 `422`。
- 第 5 步以後只有對照任務設定與題目的部分。第 4 步指出形狀不對的那一筆，後面不再查。
- 位置由 `check_answer_payload` 以存下的鍵名給（`outputs.1.bypass_reason`），端點換成請求的鍵名：`kind` 變成 `outputType`、`bypass_reason` 變成 `bypassReason`，其他鍵同名。第 5 步以後的位置用同一個格式。
- 預填的分數超出範圍、還沒重新評分時，存草稿的請求裡**沒有那個維度**（畫面當作還沒作答），不是把 9 送來。
- **文字和位置不一致時拒絕**，不自動改：瀏覽器若忘了把位置換成碼位，題目裡有表情符號就會存成別的字；自動改會讓這種錯不被發現。比對用的是 `getAnnotationWorkspaceItem` 給的同一份文字。
- **不查三元組的兩端是不是既有的實體**：預填的三元組可以只有文字、沒有對應的實體。畫面只讓人選既有的實體，這一點由畫面保證。
- 錯誤的位置是第幾種輸出、第幾筆，例如 `outputs.1.value.spans.0`；不含標籤、文字、分數或設定的名稱。

### 整合的連帶

設定裡有一種輸出類型登錄的 `entitySource` 指向另一種、而且兩種都在時，被指的那一種勾了無法判定，前者就跟著變成 `value` 空、已勾、同一段理由。平台自己做，不看瀏覽器替它送了什麼，也不看它自己允不允許；之後才做第 4 步；連帶的那一種沒有自己的內容，它的錯誤拿掉，所以缺理由時只報被指的那一種。反方向不連帶。

### 怎麼不寫輸出類型的名稱

`check_answer` 只看三樣登錄的東西：`presentation`（五種形狀）、`answer_rules`、`entitySource`。#1258 的規劃裡 `answer_rules` 已有「最多幾條路徑」「位置是不是必填」「能不能相交看哪一個設定」；本單補兩項，值都是**設定的欄位名**：

| 項目                   | 用在    | 現在誰有                                 |
| :--------------------- | :------ | :--------------------------------------- |
| 標籤的選項在哪一個欄位 | 第 6 步 | 單選、多選、兩種範圍；關係是選填的那一份 |
| 字數上限在哪一個欄位   | 第 8 步 | 自由文本                                 |

最多可選與分數範圍不必另外登錄：前者在清單已有的 `prefill.selectionLimit`，後者在宣告為 `dimension`、`dimension_list` 的欄位，讀法和 #774 的 `dimension_names` 相同。載入時檢查欄位真的存在，寫錯服務起不來。外框把同一份登錄給瀏覽器（`answerRules`，由 `published_rules` 從 `AnswerFormat` 取得），瀏覽器不得以「第一個這種欄位」去猜；案例檔有三種虛構的輸出類型，同一種欄位各有兩個。測試用一種虛構的輸出類型走完存草稿、被擋、送出；另有掃描禁止這幾個檔案出現任何輸出類型的鍵（沿用 #778 的 `test_answering_no_type_names.py`，把檔案加進去）。

### 大小

| 上限      | 值     | 為什麼                                                                            |
| :-------- | :----- | :-------------------------------------------------------------------------------- |
| 請求 body | 5 MiB  | 一筆紀錄最多 1 MiB，整理成預填最多約 5 倍（#778）；預填可以直接送出，所以不能更小 |
| 理由      | 500 字 | 決定 8                                                                            |

沒有另外限制筆數。相交的檢查先排序再比相鄰，十萬筆也不會變成兩兩比較。

## 時間

- **登入紀錄**取自這次請求的 `Principal.session_id`，交給 `record_history`。
- **完成時間由平台決定**：紀錄與歷程用第 5a 步之後讀的同一個 `now`；最後活動在第 5 步寫，早一點點。
- **起算時間由瀏覽器給，每次必帶**，以平台的時鐘表示：每個回應的外層都有 `timestamp`，瀏覽器以它加上收到之後穩定時鐘（`performance.now()`）走過的時間，不用電腦的日期，因為日期可能不準，也可能被改。同一次開啟的每次寫入送**同一個值**，累計耗時才會取最大的那一個。
- **同一次開啟**：從第一次看到那一筆開始，內容還留在頁籤裡就是同一次，看別筆的時間不算；存過、離開、再回來才是新的一次（決定 7）。
- 耗時是累計的毫秒，量不到送 `null`。

| 送來的                                                             | 存成                                 |
| :----------------------------------------------------------------- | :----------------------------------- |
| 耗時在 0 到 2147483647，而且不超過「現在減起算時間」加 60 秒       | 量到                                 |
| `null`、負的、超過上限、比經過的時間還長、起算時間在未來 60 秒以上 | 未知；起算時間照存，在未來的改成現在 |
| 沒有起算時間，或格式不對                                           | `422`                                |

不寫事件的那幾種情況也不記耗時。

## 讀回與之後的數字

`getAnnotationWorkspaceItem` 多 `answer`：修訂記號、狀態、最近寫入時間，與整筆作答。沒有紀錄時狀態是待標記、作答是空的，但**仍有修訂記號**。同一個名額還沒有紀錄時，每次讀到的記號都相同；所以畫面手上有沒存的內容、讀到的是待標記、記號卻和記下的不同，那份內容就屬於上一輪（Q9），不必多給欄位。同一輪的試標回合不會再抽到用過的樣本（規格 03-03 §試標回合與修訂紀錄 第 8 條、`run_selection.py` 的 `used`），所以同一筆又派給他，只會是退回草稿之後的新一輪，或作業收走後又派回來；和 S401 (7)「同一輪開始了新的回合」分得開。有草稿時畫面整筆照它，不再帶入預填（決定 5）。讀回時不重新檢查，舊的不合法內容照給，由畫面標出來（S102、S293、S297）。這一條經既有的 `current_record`：只給目前受派、而且是作者的人，作廢的不給。

另給 `answer.changeableAfterSubmission`：`final_by_role` 的相反。還沒送出時是「送出之後還能不能改」，否就顯示 S413 的那一行；已送出時是「現在還能不能改」，否就顯示 S412 的那一句並停用兩顆按鈕。每次讀都重算，不鎖；回合結束與審核中不在這裡，由 #1319 另給。

| 地方                           | 讀什麼                      | 本單要做的                                 |
| :----------------------------- | :-------------------------- | :----------------------------------------- |
| 左欄的狀態、進度、清單、完成率 | 紀錄的 `status`，既有的算法 | 無。畫面以寫入的回應更新那一列，並重讀外框 |
| 今日完成                       | `submitted_at`              | 無；重送不改它                             |
| 概覽的剩餘數、完成檢查         | `slot_counts`               | 無                                         |
| 成員的最後活動                 | `last_activity_at`          | 寫入時更新；它現在沒有任何人寫             |
| 處理狀況、累計耗時             | #774 的歷程                 | 無                                         |
| 審核員的清單                   | 已送出的紀錄                | #776、#1228                                |

**下一筆**：`next_unsubmitted` 依清單順序往後找第一筆自己的、沒有排除、沒有送出的；沒有就從頭找。各一句、走 `(task_run_id, list_position)`，找到就停。只回識別碼；位置與筆數由畫面帶著它重讀外框取得。`null` 是全部送完。

## 關鍵情境

共同的前段（登入、作用角色、`404` 與 `403`）照 #1279，以下從授權通過畫起。

| 用到平台什麼                       | 條目（04-02-，另有標明）                                                                                                    |
| :--------------------------------- | :-------------------------------------------------------------------------------------------------------------------------- |
| 送出                               | S118、S291、S326、S327、S170、S171、S324、S317、S110、S146、S321、S103、S396、S404、S405、S407、S414                        |
| 送出被擋（瀏覽器先擋，平台同樣擋） | S293、S297、S140、S141、S142、S160、S173、S05、S75、S89、S92、S102、S415                                                    |
| 存草稿與讀回                       | S163、S164、S169、S10、S33、S117、S399、S401、S403、S408、S412、S413                                                        |
| 每一種回應都沒有答案               | 05-03-S22                                                                                                                   |
| 都在畫面上，平台沒有事要做         | S116、S138、S139、S143、S144、S325、S328、S161、S162、S165、S166、S167、S168、S172、S288、S29、S397、S398、S400、S406、S410 |

### Scenario: 存了草稿顯示時間

S10、S33 走同一條；S164 是最後三行。

```mermaid
sequenceDiagram
  participant Client
  participant Router
  participant S as AnnotationWriteService
  participant C as check_answer
  participant Repo as AnnotationWorkRepository
  participant H as record_history
  participant DB
  Client->>Router: PUT …/annotation-draft（整筆、修訂記號、起算時間、耗時）
  Router->>S: write(draft)
  S->>DB: 那一筆在自己目前那一份裡；設定、題目
  opt 不是自己的、被排除、別的回合、不存在
    S-->>Client: 404，全部相同
  end
  S->>C: 草稿的規則：可以沒答完
  opt 不合法
    C-->>Client: 400：第幾種輸出、第幾筆、規則代碼
  end
  S->>Repo: touch_membership、lock_slot
  Repo->>DB: UPDATE 成員資格；SELECT 名額 FOR UPDATE
  S->>Repo: current_record
  alt 內容相同
    S->>DB: rollback
    S-->>Client: 200：原本的時間與記號
  else 內容不同，記號相符
    S->>Repo: write_record（saved，版本加一）
    S->>H: 已存草稿，沒有快照
    S->>DB: commit
    S-->>Client: 200：savedAt、新的記號
  end
  Client->>Router: GET …/annotation-workspace-items/{datasetItemId}（重新整理）
  Router->>DB: 題目與自己的紀錄
  Router-->>Client: 200：同一個 savedAt
```

### Scenario: 版本衝突擋覆寫

```mermaid
sequenceDiagram
  participant A as 分頁甲
  participant B as 分頁乙
  participant S as AnnotationWriteService
  participant DB
  A->>S: 存草稿，記號 r1
  B->>S: 存草稿，記號 r1，內容不同
  S->>DB: 甲：成員資格、名額的鎖
  Note over S,DB: 乙等在成員資格那一列
  S->>DB: 甲：寫第 2 版、一筆事件、commit
  S-->>A: 200，記號 r2
  S->>DB: 乙：拿到鎖，讀到第 2 版
  alt 內容和第 2 版相同
    S-->>B: 200，記號 r2，不寫
  else 不同
    S->>DB: rollback
    S-->>B: 409 ANNOTATION_VERSION_CONFLICT，不含別的分頁存了什麼
  end
```

### Scenario: 提交後載入下一筆

S171、S324 只差最後一步。

```mermaid
sequenceDiagram
  participant Client
  participant S as AnnotationWriteService
  participant C as check_answer
  participant Repo as AnnotationWorkRepository
  participant L as AnswerLockReader
  participant H as record_history
  participant N as next_unsubmitted
  participant DB
  Client->>S: PUT …/annotation-submission
  S->>C: 送出的規則
  S->>Repo: touch_membership、other_roles、lock_slot、current_record
  S->>L: 這一次執行還在進行嗎；另一個角色讓它定下來了嗎
  opt 已經結束
    L-->>Client: 409 ANNOTATION_ROUND_CLOSED
  end
  S->>Repo: write_record（submitted；submitted_at 只在第一次寫）
  S->>H: 已送出，整筆作答的快照，紀錄的識別
  S->>DB: commit
  S->>N: 往後第一筆還沒送出的，沒有就從頭找
  alt 還有
    S-->>Client: 200：nextItemId 是第 4 筆（S170）；從頭找到第 2 筆（S324）
  else 全部送完
    S->>S: after_all_submitted，第一次送出這一筆或同內容再送時；改了再送不說
    S-->>Client: 200：nextItemId 是 null（S171）
  end
```

### Scenario: 任一區塊沒完成就擋

S141、S142、S173、S103、S92、S75、S89、S102、S293、S297、S05 走同一條，差在規則代碼。

```mermaid
sequenceDiagram
  participant Client
  participant S as AnnotationWriteService
  participant W as workspace_outputs
  participant C as check_answer
  participant DB
  Client->>S: PUT …/annotation-submission（繞過了畫面的檢查）
  S->>DB: 設定、題目
  S->>W: 設定完整嗎
  S->>C: 整筆一起查
  C-->>S: 每一個錯：第幾種輸出、第幾筆、代碼
  S-->>Client: 400 ANNOTATION_INVALID，errors 全部列出
  Note over S,DB: 沒有開寫入的交易：沒有紀錄、事件，最後活動不變
```

### Scenario: 實體的無法判定連帶關係並共用理由

```mermaid
sequenceDiagram
  participant Client
  participant S as AnnotationWriteService
  participant C as check_answer
  participant H as record_history
  participant DB
  Client->>S: 送出：實體勾了無法判定並有理由；關係不論送什麼
  S->>C: 清單的 entitySource 指向實體，兩種都在
  C->>C: 關係改成無法判定、同一段理由
  opt 理由是空的
    C-->>Client: 400：只指名實體的 bypassReason
  end
  S->>DB: 寫紀錄：兩種各一筆
  S->>H: 快照：兩種的理由相同
  S-->>Client: 200
```

### Scenario: 已送出的那一筆改了可以再送一次

沒有改就再送時，走「內容相同」那一條，不寫，照樣回下一筆。最後兩行是 S408。

```mermaid
sequenceDiagram
  participant Client
  participant S as AnnotationWriteService
  participant Repo as AnnotationWorkRepository
  participant H as record_history
  participant DB
  Client->>S: 送出，內容改過，記號是已送出的那一版
  S->>Repo: 鎖、讀紀錄：已送出
  S->>S: 記號相符，審核員還沒送出審核
  S->>Repo: 同一列：作答、版本加一、saved_at；submitted_at 不動
  S->>H: 第二筆已送出，時間是這一次
  S->>DB: commit
  S-->>Client: 200
  Client->>S: 對同一筆存草稿
  S-->>Client: 409 ANNOTATION_ALREADY_SUBMITTED，紀錄不變
```

### Scenario: 也負責審核或管理的人改不了已送出的答案

S412 是第一段；S414 三種在第二段。

```mermaid
sequenceDiagram
  participant Client
  participant S as AnnotationWriteService
  participant M as TaskMembershipRepository
  participant Repo as AnnotationWorkRepository
  participant L as AnswerLockReader
  participant DB
  Client->>DB: GET 題目：自己的紀錄與 other_roles（不鎖）
  DB-->>Client: 200：changeableAfterSubmission 是 false
  Client->>S: 送出或存草稿
  S->>Repo: touch_membership
  S->>M: other_roles(for_update)
  M->>DB: SELECT 狀態、updated_at … FOR NO KEY UPDATE
  S->>S: now = clock()
  S->>Repo: lock_slot、current_record：已送出
  alt 送出的內容和存著的相同
    S-->>Client: 200：原本的結果與下一筆，不寫（S414 (2)）
  else 內容不同，或是存草稿
    S->>L: 執行還在進行；另有角色從送出到現在啟用過
    L-->>S: submission_final
    S->>DB: rollback
    S-->>Client: 409 ANNOTATION_SUBMISSION_FINAL（S414 (1)、(3)）
  end
```

### Scenario: 標記員讀不到答案

```mermaid
sequenceDiagram
  participant Client
  participant S as AnnotationWriteService
  participant DB
  Note over Client,DB: 兩份只差切分與答案的資料集，各走一遍
  Client->>S: 存草稿、送出、每一種拒絕、讀回
  S->>DB: 只讀設定、dataset_item 的題目欄位、自己的名額與紀錄
  Note over S,DB: 沒有任何一句讀 dataset_item_private 或分類清單
  S-->>Client: 除了識別碼、時間與追蹤編號，逐字相同
```

## 測試

整合測試用真的路由與兩種資料庫。

| 驗什麼                     | 測試                                                                                                                                                                                                                                                                                                                       |
| :------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 兩邊的檢查相同             | 形狀與完不完整由 #774 的案例檔驗，這裡不重複。`tests/unit/task/test_answer_check.py` 與前端的 `answer-check` 測試跑同一份案例檔：八種互動種類的每一條規則，草稿與送出各一次；表情符號前後的位置；3.4；維度叫 `split`；沒有類型的三元組；連帶的兩個方向                                                                     |
| 不寫輸出類型的名稱         | 虛構的輸出類型走完存草稿、被擋、送出、讀回；掃描                                                                                                                                                                                                                                                                           |
| 上面兩張表的每一列         | `tests/integration/task/test_annotation_writes.py`：結果、版本、兩個時間、事件筆數、最後活動                                                                                                                                                                                                                               |
| 什麼都不留                 | 每一種拒絕之後，三張表逐欄和之前相同                                                                                                                                                                                                                                                                                       |
| 只有一筆已送出             | `test_annotation_writes_race.py`，PostgreSQL 兩條真的連線：同內容同時送出，一筆事件；內容不同，一成功一衝突；第一次寫入時也一樣                                                                                                                                                                                            |
| 和停用、排除、退回草稿同時 | 同上：每一對兩種先後都跑，沒有死結，結果只有規定的那兩種。拿掉第 5 步的鎖時測試要失敗；把第 6a 步併回第 6 步時，「送出等著、排除先確認」那一則要失敗                                                                                                                                                                       |
| 重送                       | commit 之後丟掉回應再送；再改一次內容，重讀後採用新的記號                                                                                                                                                                                                                                                                  |
| 也負責審核或管理的人       | `tests/unit/task/test_answer_lock.py`：`final_by_role` 的每一列，含時間相等與「先停用、後移除」。整合：S412 六種、S413 四種、S396 (5)、S414 三種，存草稿與記號過期都是同一個碼；回合結束時先回那一個碼                                                                                                                     |
| 角色與送出同時             | `test_annotation_writes_race.py`，PostgreSQL 兩條真的連線：上面「同時發生」那張表的每一列。停用在讀了舊時鐘之後才等鎖，仍要判成「送出後才結束」；拿掉第 5a 步的鎖，或把停用的時鐘移回鎖之前，測試要失敗。另一條連線在第 5a 步或 `lock_member` 拿著鎖時，新增一列外鍵指向那個成員的資料，不用等；換回 `FOR UPDATE` 時要失敗 |
| `updated_at` 不被動到      | 存草稿、送出之後，自己每一列成員資格的 `updated_at` 不變                                                                                                                                                                                                                                                                   |
| 不說別人的事               | 有沒有別人作答過、審核過，`409` 與讀題目除了識別碼、時間與追蹤編號逐字相同                                                                                                                                                                                                                                                 |
| 記號                       | 新的一輪又派到同一筆：`404`，不是「回合結束」；停用後重新派回來；格式不對、別人的記號                                                                                                                                                                                                                                      |
| `404` 相同                 | 不存在、別人的、別的回合、被排除、角色移除、任務封存，本文除了追蹤編號逐字相同，而且先於 `400`                                                                                                                                                                                                                             |
| 答案隔離                   | `test_annotation_writes_isolation.py`：兩份資料集逐字比對，含每一種拒絕與 log；反例必須失敗；SQL 監聽確認沒讀受保護的表                                                                                                                                                                                                    |
| log                        | 作答、理由、標籤與分數都帶記號，log 裡找不到                                                                                                                                                                                                                                                                               |
| 時間                       | 上面那張表的每一列；同一次開啟三次寫入，累計取最大                                                                                                                                                                                                                                                                         |
| 上限                       | 5 MiB 收、多一個位元組 `413`；經 nginx 的那一條由 `backend` 的 envelope 回答                                                                                                                                                                                                                                               |
| 大量資料                   | 200,000 個名額：句數不變；`next_unsubmitted` 在最後一筆才找到時的時間，量測並記下                                                                                                                                                                                                                                          |
| 真的作答重跑前面的單       | #1279 以準備資料驗過的左欄狀態、進度與清單                                                                                                                                                                                                                                                                                 |

`critical-coverage.json` 的「答案隔離」加 `service/annotation_writes.py`、`answer_check.py`。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`、`error-codes.mdx`、`endpoint-authorization.mdx`

| 文件                         | 節                              | 異動 | 摘要                             |
| :--------------------------- | :------------------------------ | :--- | :------------------------------- |
| `backend-modules.mdx`        | §04-02 儲存草稿與送出（規劃中） | 新增 | 規則、分層、類別圖、送出的時序圖 |
| `error-codes.mdx`            | §標記作答的寫入（規劃中）       | 新增 | 六個碼                           |
| `endpoint-authorization.mdx` | §儲存草稿與送出的端點（規劃中） | 新增 | 兩個寫入、讀題目多給的作答       |
| 三份                         | §決策紀錄                       | 新增 | 各一列，標為規劃                 |

`frontend-routes.mdx` 由 `ui-design.md` 那一側改。

## 資料模型異動

- 字典：`docs/diagrams/architecture/data-table-dictionary.mdx`
- ER：`docs/diagrams/architecture/database-schema.er.json`

| 表                  | 異動     | 欄位／索引                                                                                       | 波及的表 | Alembic migration 可逆 | SQLite 與 PostgreSQL 的差異              |
| :------------------ | :------- | :----------------------------------------------------------------------------------------------- | :------- | :--------------------- | :--------------------------------------- |
| `annotation_record` | 只改說明 | `submitted_at` 是**第一次**送出的時間；`saved_at` 是最近一次寫入，含送出；`version` 每次寫入加一 | 無       | 沒有 migration         | 只有第 5a、6 步的鎖不同：SQLite 沒有列鎖 |

沒有新的表、欄位、索引或限制。

## 給使用者的介面說明

本次無共用元件異動（`app/core/` 不改）。

## 權限檢查點

| 動作           | 誰                               | 檢查                                                         |
| :------------- | :------------------------------- | :----------------------------------------------------------- |
| 存草稿、送出   | 作用角色是標記員，那一筆是自己的 | 授權依賴一次，交易裡第 5、6 步再一次，不沿用打開頁面時的結果 |
| 讀回自己的作答 | 同上                             | `own_answer.py` 的 `current_record`                          |

對到 PRD §權限矩陣「04 標記清單與標記工作區（產出標記）」標記員的 `R/C/E (o)`，沒有超出上限；同時是審核員或專案負責人也不放寬，而且送出之後就不能再改（比只當標記員的人嚴）。寫入有既有的 CSRF 檢查。

**標記員能接觸到的地方看不到答案**：本單不讀受保護的表；檢查只對照設定與題目；拒絕只說第幾種輸出、第幾筆與規則代碼；另有角色的人只知道「不能再改」，看的是他自己的成員資格；版本衝突不說別的分頁存了什麼；「不是自己的」不說原因。

## 要請別的單改的

### #774（`annotation-history`）

**對過它的程式**（2026-12-24，`74094c287`）：鎖的順序、交易、時間、耗時、登入紀錄、角色與 `source_id` 都和下面的步驟相符；`record_history` 會再鎖一次同一個名額，自己已經拿著，不會等。它用模組裡的常數讀輸出類型的清單，不能經 dependency 換掉，測試虛構的輸出類型時要一起換。本單不用 `HistoryReader`，也不碰 `REVIEW_STANDINGS`。

它原本把「已提交而內容不同」寫成拒絕，和決定 1 不同。**下表都已改好**，2026-12-23 和它的最終規劃對過，兩邊相同：寫入的先後、已存草稿沒有快照、耗時不合理記成未知、檢查的參數（現在是五個）。當時要改的句子：

| 檔案                                                               | 現在的句子                                                                                      | 改成                                                                                                                               |
| :----------------------------------------------------------------- | :---------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------- |
| `system-design.md` §後面的單怎麼呼叫，「**提交**」那一點           | 「已經是『已提交』時，同內容回原結果，不同內容拒絕，兩種都不寫紀錄、也不呼叫 `record_history`」 | 「已經是『已提交』時，同內容回原結果，不寫紀錄、也不呼叫；不同內容、版本相符、審核員還沒送出審核時，更新紀錄並再寫一筆『已送出』」 |
| 同一點的最後一句                                                   | 「#779 要以兩條真的連線測『只有一筆已送出』」                                                   | 加「（同內容）」，單號改 #1317                                                                                                     |
| `system-design.md` 同一節的表與其他提到 #779 的地方                | 「#779」                                                                                        | #1317（拆單）                                                                                                                      |
| `api-contract.md` §寫入「呼叫之前要自己擋成 `422` 的」，耗時那一列 | 超出 0 到 2147483647 由呼叫端回 `422`                                                           | 呼叫端回 `422`，**或改記成未知**；存草稿與送出選後者，因為計時有問題不擋作答                                                       |
| `backend-modules.mdx` §標記歷程「寫入」那一點                      | 「呼叫端鎖到名額之後先看自己的狀態，重送時不呼叫」                                              | 「同內容重送時不呼叫」                                                                                                             |

程式不用改：`record_history` 本來就不判斷重複，同一個名額可以有好幾筆「已送出」。

### 其他

| 單           | 要做什麼                                                                                                                                                                           |
| :----------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #778         | `ui-design.md` §畫面狀態的「只讀（已送出、已鎖住）」拿掉「已送出」；讀題目的 `answer` 有作答時不帶入預填                                                                           |
| #1319        | `AnswerLockReader` 加審核中與已定稿兩個原因與先後，各一個錯誤碼；讀題目時問同一個方法、告訴畫面。寫入的步驟不必改（`design.md` D3）                                                |
| #1318        | 第 12 步拿掉；位置多一種「第幾則」                                                                                                                                                 |
| #1327        | 第一次送出時的分派接在第 12 步之後、第 13 步之前，同一個交易。它要的 `FOR NO KEY UPDATE` 本單一開始就這樣寫                                                                        |
| #1229        | 更新審核員的 `last_activity_at` 時，`updated_at` 要明白寫回原值，見[§也負責審核或管理的人](#也負責審核或管理的人)                                                                  |
| #1228、#1229 | 見[§已送出的再送一次](#已送出的再送一次)                                                                                                                                           |
| #1279        | 它的兩條契約擋住讀回：「回應不得有作答內容，含自己的」與「標記工作區的讀取不得使用作答內容的出口」。本單改成：只有題目的 `answer` 可以有，而且只經 `current_record` 讀自己的那一份 |
| #1258        | 它禁止 `answer_payload` 出現在名單外的檢查，登記 `service/annotation_writes.py`；`answer_rules` 沿用本單補的兩項                                                                   |

## 誰先合併

| 需要的                                                                   | 來自  | 還沒合併時     |
| :----------------------------------------------------------------------- | :---- | :------------- |
| `record_history`、`check_answer_payload`、`presentation`、`answer_rules` | #774  | 不能開工       |
| 三個工作區端點、`WORKSPACE_GRANT`、`ShareKey`                            | #1279 | 不能開工       |
| `workspace_outputs`、`answering`、前端的 `answer-check.ts`               | #778  | 不能開工       |
| Q75 到 Q83 的條文                                                        | #1321 | 不能移到 Ready |

## 技術待決問題

都已決定：T1 留給 #1319；T2 照建議先量。

| #   | 問題                                                                        | 建議（已寫進本設計）                                                                                                                                                                                                              | 影響               |
| :-- | :-------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------- |
| T1  | 回合已經結束時，只有寫入被拒絕時才知道；要不要在讀題目時就告訴畫面？        | 不在本單。#1319 加「鎖住的原因」時一起給，在那之前沒有回合會這樣結束                                                                                                                                                              | 讀題目多一個欄位   |
| T2  | `next_unsubmitted` 在 20 萬筆、只剩最後一筆時要走完整份清單，而且拿著寫入鎖 | 量了：PostgreSQL 剛寫完、還沒有統計資料時 1.07 到 1.30 秒，有統計資料之後 0.22 到 0.23 秒；SQLite 1.20 到 1.21 秒。超過 1 秒，所以改成 commit 之後再找。找本身的上限改成 commit 之後 2 秒（clarification Q12），見 `design.md` D6 | 第 13、14 步的先後 |
