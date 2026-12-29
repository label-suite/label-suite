# System Design

本文件是 change `annotation-review-submission`（issue #1229）的後端設計，脈絡基準是同目錄的 `system-analysis.md`，用詞也照它。端點的欄位在 `api-contract.md`，畫面在 `ui-design.md`。2026-12-28 照 `main`（`2a8aac3a6`）與 #1228 的分支（`2811886d2`）的程式重寫，檔案與函式是真的名稱；#1319 的照它的規劃（`5b8cd4dc9`）。

`TK/` 是 `backend/app/modules/task/`，`BT/` 是 `backend/tests/`，`IT/` 是 `backend/tests/integration/task/`。

## 決定

| #   | 決定                                                                                             | 沒選的做法                                | 這樣做的代價                                                                                                                 |
| :-- | :----------------------------------------------------------------------------------------------- | :---------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------- |
| N1  | **一個寫入端點** `updateReviewSubmission`，第一次送出與改判都用它                                | 改判另開端點                              | 請求要帶「看到的是第幾次審核」。換到檢查、寫入、歷程只有一條路                                                               |
| N2  | 整筆在 `ClosingActionRunner.run` 裡，重送由它的 `replay` 回答                                    | 自己管交易                                | 同一個任務的審核一個接一個成立。換到「最後兩件同時做完」只結束一次                                                           |
| N3  | 請求帶兩個記號：**看的是哪一版答案**（#1228 的 `answer.revision`）、**看到的是第幾次審核**       | 只帶答案的版本                            | 多一個欄位。少了它，舊視窗會把改判過的內容蓋掉（規格 §當事審核員重入 第 10、11 條）                                          |
| N4  | 有沒有改過、會不會定稿、有幾個爭議項，由平台在送出時用 #1228 的 `compare` 算                     | 相信畫面送來的                            | 每次多比對一次                                                                                                               |
| N5  | 爭議項的**個數**存成修訂的一欄，項目仍每次推導                                                   | 放在 JSON 裡；不存                        | 一個 migration。放在 JSON 裡，整個任務的合計在兩種資料庫要兩種寫法                                                           |
| N6  | 修改自己的審核時**不存決策草稿**，內容只留在頁籤裡                                               | 存草稿、再按「修改」時還原                | 改到一半重新整理就沒了，瀏覽器會先問                                                                                         |
| N7  | 「可處理」是 `ReviewerShareRepository` 的**一段條件**，下一個單位與剩餘量是它的兩個結果          | 各算各的                                  | 沒有                                                                                                                         |
| N8  | 定稿卡的責任鏈從歷程推，經 `HistoryReader` 的**一種新用途**                                      | 從審核的修訂拼                            | `level_for` 多一種用途。規格要責任鏈只有一份                                                                                 |
| N9  | **所有的拒絕先以只讀決定**，再開寫入的交易；鎖住之後同一組函式再問一次。重送也先在只讀那一段回答 | 進交易才檢查                              | 檢查做兩次。換到被拒絕的人不必等別人，等待的長短也說不出有人在動                                                             |
| N10 | 收尾動作鎖任務時**寫回原本的 `updated_at`**；只有任務狀態真的改變才更新                          | 照現在的 `lock_task` 更新；另外記住再還原 | 改 `ClosingActionRunner` 一行，之後的排除、仲裁與裁定都一樣；別的 `lock_task` 不改。現在產品裡還沒有人呼叫它，沒有行為要遷移 |
| N11 | 定稿卡只給動作、姓名與時間；**別人改過的值不給**，只有標記員那一側也有的項目才說得出是哪一項     | 把每一步的值都給                          | 別人加過又收回的項目，別的審核員只看得到輸出類型的名稱                                                                       |

## 分層與類別

都在 `TK/`。單一檔案不得超過 400 行（`BT/unit/test_size_limits.py`）；`service/review_workspace.py` 不再加東西。

| 層         | 檔案                                                     | 狀態 | 做什麼                                                                                |
| :--------- | :------------------------------------------------------- | :--- | :------------------------------------------------------------------------------------ |
| Router     | `router/review_workspace.py`                             | 修改 | 一個 `PUT`                                                                            |
| Schemas    | `schemas/review_submission.py`                           | 新增 | 請求與回應；`schemas/review_workspace.py` 的一個單位多四個欄位                        |
| Service    | `service/review_submission.py`                           | 新增 | `ReviewSubmissionService.submit`：只讀的檢查、交給收尾動作、成立之後讀下一個          |
| Service    | `service/sent_review.py`                                 | 新增 | `SentReviewReader`：自己送出的審核、走過的路、定稿卡。只由 `review_unit_reader.py` 用 |
| Service    | `service/review_unit_reader.py`                          | 修改 | 接上 `SentReviewReader`；`own_dispute` 也讀實體清單                                   |
| Service    | `service/history_reader.py`、`history_visibility.py`     | 修改 | `settled_chain`：只給已定稿的單位                                                     |
| Service    | `service/closing_actions.py`                             | 修改 | 鎖任務改用 `hold_task`（N10）                                                         |
| Service    | `service/review_events.py`                               | 新增 | `after_all_reviewed`：#740 的接點，現在只記一行 log                                   |
| 純函式     | `review_outcome.py`                                      | 新增 | 檢查、每一種有沒有改過、定稿或爭議、個數；修訂的內容                                  |
| 純函式     | `conflict_chain.py`                                      | 新增 | 由歷程的事件排出每一項的責任鏈                                                        |
| Repository | `repository/review_revisions.py`                         | 新增 | `record`（新增修訂並推進單位）、`latest_own`、`standing`。修訂的 model 只准它 import  |
| Repository | `repository/reviewer_share.py`                           | 修改 | `remaining`、`next_actionable`                                                        |
| Repository | `repository/member_writes.py`                            | 修改 | `hold_task`：和 `lock_task` 同一把鎖，寫回原值；`lock_task` 不改                      |
| Models     | `models/review_revisions.py`                             | 修改 | 多 `dispute_count`                                                                    |
| 錯誤       | `errors.py`、`backend/app/i18n/{zh-TW,en}/messages.json` | 修改 | 三個新的碼                                                                            |
| 設定       | `frontend/nginx.conf`                                    | 修改 | 這個路徑的 body 上限同標記員的送出（6m）                                              |

**沿用、不改**：`check_answer`、`answer_rules`、`answered_item`、`work_timing`、`AnnotationWriteRepository.touch_membership`、`read_json_body`；#1228 的 `compare`、`ReviewViewerReader.locate`、`reviewed_answer`、`review_revision`；#1319 的 `lock_for_review`；`ReviewDraftRepository` 的失效；`record_history`；`RecordedStandings`（它已經說得出「由他的帳號送出過審核」，本單只以真的資料重跑）。

**搜過**：`main` 沒有審核的寫入；「下一個」只有標記員那一側的（規則不同，規格 §審核員送出之後往哪 第 5 條明寫不得沿用）與 `first_open`（含爭議中與已定稿的，是開頁面用的）。`app/core/` 不改，不加 `ignore_imports`。

```mermaid
classDiagram
  direction LR
  class update_review_submission {
    <<router，新增>>
  }
  class ReviewSubmissionService {
    <<service，新增>>
    +submit(grant AccessGrant, run_type RunType, unit_id str, request ReviewSubmissionRequest) ReviewSubmissionData
  }
  class ClosingActionRunner {
    <<service，修改>>
    +run(action ClosingAction, write Callable, *, replay Callable) T
  }
  class review_outcome {
    <<純函式，新增>>
    +review_outcome(sent Sequence~SentDecision~, annotator Sequence~Output~, rules AnswerRules, item AnsweredItem) ReviewOutcome
  }
  class ReviewOutcome {
    <<value object>>
    +problems tuple~ReviewProblem~
    +payload dict
    +settled bool
    +dispute_count int
    +events tuple~ReviewEvent~
  }
  class SentReviewReader {
    <<service，新增>>
    +read(row AnnotationTaskRow, located LocatedUnit) SentReview
  }
  class conflict_chain {
    <<純函式，新增>>
    +conflict_chain(events Sequence~HistoryContentRow~, forms Callable, own bool) tuple~Conflict~
  }
  class ReviewRevisionRepository {
    <<repository，新增>>
    +record(run LockedRun, assignment_id UUID, values RevisionValues) UUID
    +latest_own(assignment_id UUID, user_id UUID) RevisionRow | None
    +standing(assignment_id UUID) UnitStanding
  }
  class ReviewerShareRepository {
    <<repository，#1228，修改>>
    +remaining(viewer ReviewViewer, run_id UUID) Remaining
    +next_actionable(viewer ReviewViewer, task_id UUID, run_id UUID) ReviewUnitRow | None
  }
  class HistoryReader {
    <<service，修改>>
    +settled_chain(viewer HistoryViewer, assignment_id UUID) tuple~HistoryContentRow~
  }
  class AnnotationReviewRevision {
    <<model，加一欄>>
    +assignment_id UUID
    +version int
    +answer_version int
    +decision_payload dict
    +dispute_count int
    +submitted_at datetime
  }
  update_review_submission --> ReviewSubmissionService
  ReviewSubmissionService --> ClosingActionRunner
  ReviewSubmissionService ..> review_outcome
  ReviewSubmissionService --> ReviewRevisionRepository
  ReviewSubmissionService --> ReviewerShareRepository
  review_outcome ..> ReviewOutcome
  SentReviewReader --> ReviewRevisionRepository
  SentReviewReader --> ReviewerShareRepository
  SentReviewReader --> HistoryReader
  SentReviewReader ..> conflict_chain
  ReviewRevisionRepository --> AnnotationReviewRevision
```

## 檢查與結果

`review_outcome` 一次算完，擋下、寫入與後果都出自同一次。每一種輸出類型：

1. 送來的答案整理成要存的樣子，和標記員那一份 `compare`
2. **沒有改**：不再檢查答案
3. **有改**：用 `check_answer` 檢查；和標記員送出的差別只有「無法判定」不必有理由（Q93）

| 決策     | 空的答案                       | 沒有改                 | 有改                             |
| :------- | :----------------------------- | :--------------------- | :------------------------------- |
| 還沒選   | 擋：`decision_required`        | 同左                   | 同左                             |
| 通過     | 擋：`answer_required`          | 沒有爭議               | 每個差異一項                     |
| 修正     | 擋：`answer_required`          | 擋：`answer_unchanged` | 每個差異一項                     |
| 無法裁決 | **當作沒有改**，存標記員那一份 | 整個輸出類型一項       | 整個輸出類型一項；改過的答案照存 |

- 「空的」就是標記員的「還沒作答」：清單沒有任何一筆、缺維度、文字只有空白。勾了「無法判定」不是空的
- 無法裁決而改過的答案還沒寫完或不合設定時，審核照樣送出，存標記員那一份，理由是規格說無法裁決不檢查答案（spec review-submission「沒做完的送不出去而且一次說完」）
- 無法裁決而清空時不能照存：歷程的快照不收還沒作答的內容，而這份內容本來就不會用到
- 通過的理由一律存空字串
- **全部**都是「通過、沒有改」才定稿；其他是爭議中，個數是上表的合計，一定大於 0
- 試標與正式標記用同一套。試標定稿不產生最終答案，正式標記的最終答案就是標記員那一份，**都不另存**
- 降級環境（沒有吸附詞界）的答案沒有特別的分支：位置怎麼存就怎麼比（04-02-S101）

後果提示由前端的 `review-check.ts` 用同一組規則算；兩邊跑同一份案例檔 `BT/contracts/review_outcome_cases.json`。

### 修訂的內容

`decision_payload`，寫一次就不變：

```json
{
  "outputs": [
    {
      "output_key": "single_label",
      "decision": "modify",
      "reason": "語氣是反諷",
      "answer_changed": true,
      "answer": {
        "kind": "single_label",
        "value": { "paths": [["negative"]] },
        "bypassed": false,
        "bypass_reason": ""
      }
    }
  ]
}
```

每一種輸出類型一項，依設定的順序；`answer` 是審核員的整份答案，沒有改也存，改判時才能從他自己的那一份開始。和 `answer_version` 指的那一版標記答案合起來，就是規格要保留的三份（S216）：原始的、修正後的，差異每次推導。

## 送出時

### 一、只讀

一個 `read_snapshot`，拿任何鎖之前。照這個順序，一個不成立就回：

| 順序 | 做什麼                                                                                        | 不成立時                             |
| ---: | :-------------------------------------------------------------------------------------------- | :----------------------------------- |
|    1 | 授權（#1228 的 `REVIEW_GRANT`），之後才讀 body 與形狀                                         | `401`、`403`、`404`；`413`、`422`    |
|    2 | `ReviewViewerReader.locate`：名額在現在看的那一次執行裡；**自己沒有同一筆還沒送出的**；有單位 | `404`、`409 REVIEW_OWN_ITEM_PENDING` |
|    3 | 單位歸他現在的成員資格，而且他在名冊上                                                        | `409 REVIEW_UNIT_NOT_REVIEWABLE`     |
|    4 | 每一種輸出類型恰好一項                                                                        | `422 VALIDATION_FAILED`              |
|    5 | `reviewed_answer` 的那一份，以 `review_revision` 重算，就是請求帶的 `answerRevision`          | `409 REVIEW_ANSWER_CHANGED`          |
|    6 | 結束讀取，在另一個執行緒算 `review_outcome`                                                   | —（先記著問題）                      |
|    7 | 內容和他最近一次送出的相同                                                                    | 直接 `200`，不拿鎖、不寫             |
|    8 | 送出過幾次就是請求帶的 `reviewRevision`                                                       | `409 REVIEW_SUBMISSION_CONFLICT`     |
|    9 | 分支是 `reviewable` 或 `own_dispute`                                                          | `409 REVIEW_UNIT_NOT_REVIEWABLE`     |
|   10 | `review_outcome` 沒有問題                                                                     | `400 REVIEW_INVALID`，列出全部       |

第 3 步先於第 5 步：不歸他的人聽不到標記員有沒有再改。第 7 步在第 8、9 步之前：讓單位定稿的那一次，重送時單位已經不能審。

### 二、寫入的交易

`ClosingActionRunner.run` 先做：`hold_task` 鎖住任務（SQLite 的第一句寫入）、他現在仍有審核員身分、`replay`（再問一次第 7 步，給兩個視窗同時送的那一種）、那一次執行仍在進行。然後是 `write`，每一步是新的一句：

| 順序 | 做什麼                                                                                         | 不成立時         |
| ---: | :--------------------------------------------------------------------------------------------- | :--------------- |
|   11 | `touch_membership`：更新自己的 `last_activity_at`，`updated_at` 寫回原值                       | `404`            |
|   12 | `lock_for_review`：名額 → 單位                                                                 | `404`            |
|   13 | 以同一組函式再問第 2、3、5、8、9 步                                                            | 同上表，整筆退回 |
|   14 | `ReviewRevisionRepository.record`：新增修訂；單位的次數加一、時間；要定稿時同時寫 `settled_at` | 例外：整筆退回   |
|   15 | 他在這個單位的決策草稿失效                                                                     | 同上             |
|   16 | `record_history`：每一種輸出類型一筆，「通過」在前，來源是這份修訂                             | 同上             |

之後由它檢查試標的回合是不是做完了，一起 commit。`write` 的時間都用同一個 `now`，所以送出就定稿時 `settled_at` 等於 `reviewed_at`。

- **上鎖的順序**照 #1319 §每一個寫入的人怎麼上鎖：任務 → 自己的成員資格 → 名額 → 單位 → 草稿與修訂。**拿到單位之後不再鎖執行、任務或成員資格，也不呼叫 `ReviewAssignment`**
- **回合完成檢查接在最後**：它改任務的狀態時，那一列早就在自己手上；回合與 IAA 的結果只有 IAA 計算會拿，它不碰前面任何一種
- **不碰 `annotation_record`**：版本、時間與狀態都不變，標記員看不出審核的時刻
- 歷程的先後：先「通過」，再「修正」與「無法裁決」，各依設定的順序。同一次的時間相同，規格 04-01 §處理狀況 第 52 條取最後寫入的那一筆，清單、之後的操作紀錄與儀表板都照它。責任鏈依輸出類型分開取，重送比的是修訂的內容，都不看同一次裡的先後
- 歷程：`accepted`、`modified`、`bypassed` 各對到決策；有改過的一定附整份快照。起算時間與耗時只在第一筆，照 `work_timing`

### 重送

「內容相同」是整理後的 `decision_payload` 逐字相同（決策、理由、答案、有沒有改過）。起算時間、耗時與 `reviewRevision` 不比。回的是現在的狀態與重算的下一個單位，不是存下來的回應。

### 同時發生

PostgreSQL 都用兩條真的連線、兩種先後、每一則有時限；標 S 的 SQLite 也做（磁碟上的檔案）。

| 送出審核和誰同時                           | 結果                                                                                                               |
| :----------------------------------------- | :----------------------------------------------------------------------------------------------------------------- |
| 標記員改過再送（S）                        | 都要同一個名額。標記員先：第 13 步的版本不符，審核不寫入（S409）。審核先：標記員得到鎖的原因（#1319 的 S329 重跑） |
| 同一個人的兩個視窗（S）                    | 任務的鎖讓它們一前一後。內容相同是重送；不同，後面那一個 `409 REVIEW_SUBMISSION_CONFLICT`（S431）                  |
| 兩位審核員做完最後兩個（S）                | 回合恰好結束一次、IAA 恰好排入一次（`assert_two_last_actions_complete_once`）                                      |
| 同一個單位存決策草稿（第一次存、改過再存） | 不卡死。草稿先：一起失效。審核先：草稿 `409`，沒有留下新的                                                         |
| 同一位審核員存**另一個**單位的草稿         | 不必等                                                                                                             |
| 背景的分派，與別人第一次送出時的分派       | 不卡死；這個單位不換人，沒有人接手的照樣分出去                                                                     |
| 停用、移除這一位審核員                     | 停用先：審核不寫入、單位已換人。審核先：那個單位留給他（S367）                                                     |
| 停用、移除那一位標記員                     | 不卡死；名額與已送出的作答都留著                                                                                   |
| 加入另一位審核員                           | 不卡死；已送出審核的單位不換人                                                                                     |
| 那一筆改派給他標記                         | #1258 的改派也先鎖任務，第 13 步看得到（S388）；草稿沒有動。#1258 還沒有時，以測試直接改名額驗                     |

## 任務的更新時間

`ClosingActionRunner` 現在用 `lock_task(…, now)`，每一個收尾動作都會移動 `task.updated_at`。

**規則**：經過 `ClosingActionRunner` 的動作不移動它，只有任務的狀態因此改變時才更新。

**範圍**只有這一處：現在是送出審核，之後是重新指派與排除作業（#1258）、仲裁與例外收尾（#1350）、負責人裁定（#1259）。直接呼叫 `lock_task` 的成員異動、封存，與設定的儲存、發布、退回草稿、標記完成都照舊更新。

**依據**：主規格 `review-unit-state`「給標記員那一側只有兩個是非」不准說出審核是什麼時候；主規格 `annotation-list-access` 的任務卡依任務最近更新排，所以移動它就說出來了。

2026-12-28 逐一找過讀它的程式：

| 讀它的                                                          | 程式                                                                                                                 | 誰看得到           | 收尾動作移動它時                                                                                                                                |
| :-------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------- | :----------------- | :---------------------------------------------------------------------------------------------------------------------------------------------- |
| 挑任務時任務卡的順序                                            | `repository/annotation_tasks.py` 的 `page`                                                                           | **標記員**、審核員 | 每有人審完一筆，卡片就換位置。**改的理由**                                                                                                      |
| 任務列表的「更新時間」、預設的順序與同分時的先後                | `repository/listing.py`、`service/listing.py`、`listing_order.py`                                                    | 看得到那個任務的人 | 跟著每一次審核變；改了之後只說任務本身的改變                                                                                                    |
| 設定分頁的「最近更新時間」                                      | `service/settings.py`                                                                                                | 專案負責人、審核員 | 同上                                                                                                                                            |
| 設定的 `revision`（基本資料、換檔案、標記說明、抽樣與審核設定） | `task_settings_rules.py`；`settings_update.py`、`dataset_import_plan.py`、`guideline_update.py`、`section_update.py` | 專案負責人         | **不受影響，不是理由**：只在草稿存得進去，標記說明另加等待 IAA 確認；收尾動作只在試標中與正式標記中成立（規格 03-03 §誰能編輯、什麼時候能編輯） |

`SearchTextRepository.lock_if_current` 與接上資料集版本的那一句只寫回原值，不讀。

改成 `hold_task`：同一句條件式 `UPDATE`，寫回原值，鎖的強度與「已封存就不成立」都不變。回合結束時 `StatusChangeWriter.move` 照舊寫 `now`。`Task.updated_at` 有 `onupdate`，所以一定要明寫寫回的值，由測試守。

## 改自己的審核

| 能不能 | 條件                                                             |
| :----- | :--------------------------------------------------------------- |
| 可以   | 分支是 `own_dispute`：爭議中、他的帳號審過、在名冊上、單位仍歸他 |
| 不行   | 已定稿；離冊；被移除之後重新加入（單位不再歸他，Q92）            |
| 之後   | 有任何仲裁票就不行，由 #1350 在第 9 步加一個條件                 |

- 走的就是上面同一條路，內容從頭檢查、從頭比對
- **舊的那一份留著**，新的一份是下一個版本；單位記的是最新一次的次數與時間。狀態、個數與「已送出的審核」只看最新一份
- 全部改成通過而且沒有改答案 → 定稿（S244）。其他仍是爭議中，個數照新的一份
- 已完成的單位數與進度的分子**不變**：同一個單位只算一次
- 不存草稿（N6）；存草稿的端點照 #1228 對爭議中的單位回 `409`

## 送出之後

條件只有一段：這一次執行裡，**歸他而且待審、沒有被排除、自己沒有同一筆還沒送出的**。

- `next_actionable`：依 `review_units` 的順序取第一個；`remaining`：同一段條件的筆數，加上「有沒有因為自己還沒送出而不算的」。`next` 是空的恰好在筆數是 0 時，由同一組案例鎖住（S185）
- 成立之後另開讀取算，不佔著任務的鎖。算不出來時請求是 `500`，審核已經成立；再送一次是重送
- 爭議中而他有仲裁資格的**現在不算**，由 #1350 加成第二順位。改這一處，下一個、剩餘量、#1478 的快速審核與 #736 就一起變
- 筆數是 0、也沒有被自己擋住的時，叫 `after_all_reviewed(任務, 執行, 成員資格)`，做法同 `after_all_submitted`：commit 之後、至少一次、不得丟例外。送通知在 #740
- 回應不說回合有沒有結束

## 定稿之後看到什麼

- **走過的路** `route`：次數是 1 是 `direct`，改判才定稿是 `revised`；兩者都是 `settled_at` 等於 `reviewed_at`。不相等的是別人收尾的，本單回 `null`；#1350、#1259 各加自己的值
- **最終結果**：這兩種都是標記員那一份，就是回應裡既有的 `answer.outputs`
- **責任鏈**：`settled_chain` 給事件，`conflict_chain` 以標記員送出的快照與每一次審核的快照 `compare`，曾經是爭議項的各一列，依序是標記員、每一次審核。`direct` 一定是空的
- `settled_chain` 是 `level_for` 的一種新用途 `settled`：**單位已定稿**、檢視者是審核員、自己沒有同一筆還沒送出的 → 內容；「已存草稿」不給；單位沒有定稿 → 什麼都不給
- 快照與理由**不離開 `SentReviewReader`**（規格 04-02 §歷程的分層遮蔽 第 1、2、7 條）。回應裡的每一步只有動作、姓名與時間。那一項是什麼（`item`）只有兩種情況給：標記員那一側也有（它本來就在最終結果或原答案裡），或這個單位是檢視者自己審的。其他是 `null`，畫面只寫輸出類型的名稱（N11）
- 剩餘量就是 `remaining`，讀單位時也給，不限剛送出之後（S184）

## 哪些數字跟著變

| 數字                                             | 怎麼成立                                                                                              |
| :----------------------------------------------- | :---------------------------------------------------------------------------------------------------- |
| 單位狀態、概覽的待審與爭議、審核負荷、工作區進度 | 都由單位那一列推，#1327、#1228 已經接好；本單不寫                                                     |
| 爭議池「N 項待仲裁」                             | 本單只記 `dispute_count`；`TaskWorkloadReader` 的 `disputes_pending` 由 #1350 接（03-03-S188 在那裡） |
| 成員進度表裡審核員的三個數字                     | #1258 做，讀 `review_units`；本單送出審核之後自己會變                                                 |
| 審核員儀表板、被修改率                           | #736、05-02。每一種有沒有改過在修訂裡                                                                 |

## 花多少

| 動作             | 跟什麼一起變大                                                             |
| :--------------- | :------------------------------------------------------------------------- |
| 只讀的檢查與寫入 | 都不會：每一句以完整的鍵去查                                               |
| 回合的完成檢查   | **試標那一次執行的大小**：數名額與單位各一次，在任務的鎖裡。正式標記不檢查 |
| 成立之後的下一個 | 他自己待審的個數；不在鎖裡                                                 |
| 打開已定稿的單位 | 剩餘量跟著他待審的個數；其他固定                                           |

量測接在 `scripts/measure-annotation-reads.mjs`，多一個案例「送出審核」：200,000 筆、50 位成員、10 位審核員各 20,000 個單位，兩種資料庫，剛建好還沒統計過的 PostgreSQL 也量。另一種是 200,000 筆的試標。

| 量什麼                           | 上限                                                 |
| :------------------------------- | :--------------------------------------------------- |
| 送出一次，正式標記，從請求到回應 | 2 秒（和標記員送出相同）                             |
| 送出一次，試標，從請求到回應     | PostgreSQL 5 秒、SQLite 10 秒（和其他標記讀取相同）  |
| 試標時拿著任務的鎖多久           | 只記下，交給 #1350：同一個任務的審核與成員異動要排隊 |
| 打開一個已定稿的單位             | 2 秒                                                 |

超過就停下回報，不自己加索引。

**第一次量超過了上限**：20 萬筆的試標送出一次超過 60 秒，兩種資料庫都是。原因是完成檢查數名額的那一句（`RunProgressRepository.slot_counts`，#1147）：沒有這一次執行的統計資料時，資料庫替每一個名額走完整個任務或整次執行的標記紀錄。修法只改條件的寫法，沒有加索引：紀錄由名額自己去查，不另外比對任務，執行經函式比對。同樣寫法的「還沒送出」（數未送出、停用標記員時收回名額）、鎖名額與推進單位的兩句一起改。`test_run_progress_volume.py` 與 `test_review_submission_volume.py` 守住，包含 PostgreSQL 可能留用的計畫。沒有包含的是標記員送出、commit 之後找下一筆的 `AnnotatorShareRepository.next_unsubmitted`：PostgreSQL 的統計資料是較早一次執行的時候，它替每一筆走完整次執行；它不拿鎖，由 #1483 處理。

2026-12-29 在 GitHub 的主機上量，後端 2 顆 CPU、1 GB，每一格是最長的秒數。PostgreSQL 的「剛建好」沒有統計資料：

| 量什麼                 | 上限                    | SQLite，3 次 | PostgreSQL 剛建好，3 次 | PostgreSQL 統計過，3 次 | PostgreSQL 留用計畫，1 次（剛建好／統計過） |
| :--------------------- | :---------------------- | -----------: | ----------------------: | ----------------------: | ------------------------------------------: |
| 送出，正式標記         | 2                       |         0.52 |                    0.77 |                    0.97 |                                  0.65／0.52 |
| 送出，試標             | PostgreSQL 5、SQLite 10 |         1.56 |                    2.20 |                    1.11 |                                  1.58／0.69 |
| 打開已定稿的單位       | 2                       |         0.19 |                    0.22 |                    0.23 |                                  0.17／0.18 |
| 拿著任務的鎖，正式標記 | 只記下                  |         0.04 |                    0.03 |                    0.04 |                                  0.03／0.03 |
| 拿著任務的鎖，試標     | 只記下，交給 #1350      |         1.06 |                    1.19 |                    0.22 |                                  0.81／0.16 |
| 任務概覽               | PostgreSQL 5、SQLite 10 |         1.04 |                    1.46 |                    0.18 |                                  1.22／0.17 |
| 標記完成，數完之後被擋 | PostgreSQL 5、SQLite 10 |         1.04 |                    1.16 |                    0.17 |                                  0.85／0.16 |
| 標記員送出，找下一筆   | 2                       |         1.17 |                    1.34 |                    0.24 |                                  1.24／0.54 |

標記員送出不經過完成檢查，也不拿任務的鎖；它拿自己的鎖最多 0.04 秒。標記完成量的是正式標記，還有單位待審所以被擋，數的東西和成功時相同。

## 標記員與別人看得出什麼

| 誰                     | 收到什麼                                                                                             |
| :--------------------- | :--------------------------------------------------------------------------------------------------- |
| 標記員                 | 只有 #1319 給的原因。試標在回合結束之前，全部通過與有爭議收到的東西逐字相同；任務卡的順序不變（N10） |
| 其他審核員，爭議中     | 狀態，沒有決策、理由與修正值                                                                         |
| 其他審核員，已定稿     | 定稿卡：答案、走過的路、責任鏈裡的姓名、時間與動作；沒有理由與別人改過的值                           |
| 自己還沒送出同一筆的人 | `409`，什麼都沒有；送出審核也一樣                                                                    |

- 送出、拒絕、定稿卡與剩餘量都不讀標準答案與切分（Hard Rule 6）
- 檢查、比對與卡片只看輸出類型清單登錄的形狀與規則（Hard Rule 5）
- log 只有任務、執行、單位與結果，沒有決策、理由與答案；錯誤的 `errors` 只有位置與代碼

## 關鍵情境

### Scenario: 促成定稿那一筆不受鎖影響

S181、S221 同一條；試標的最後一個單位時，結束回合也在同一個交易裡（03-03-S329）。

```mermaid
sequenceDiagram
  participant Client
  participant S as ReviewSubmissionService
  participant O as review_outcome
  participant C as ClosingActionRunner
  participant DB
  Client->>S: PUT 送出審核：決策、答案、兩個記號
  S->>DB: 只讀：自己送出了沒有、歸不歸他、答案的版本
  S->>O: 檢查與結果
  alt 有還沒決策、空的、沒有改的
    S-->>Client: 400 REVIEW_INVALID，列出是哪幾種，沒有拿任何鎖
  end
  S->>C: run(write, replay)
  C->>DB: hold_task；仍是審核員；不是重送；執行仍在進行
  C->>DB: 自己的成員資格；lock_for_review；再問一次
  C->>DB: 修訂、單位（含定稿時間）、草稿失效、歷程
  opt 試標而且沒有剩下的
    C->>DB: 回合結束，任務等待 IAA 確認
  end
  C->>DB: COMMIT
  S->>DB: 下一個可處理的
  S-->>Client: 200：finalized。沒有說回合結束
```

### Scenario: 未定稿的送出會前進

```mermaid
sequenceDiagram
  participant Client
  participant S as ReviewSubmissionService
  participant R as ReviewerShareRepository
  participant DB
  Client->>S: PUT 送出審核，有一種是修正
  S->>DB: 成立：爭議中，記下有幾項
  S->>R: next_actionable、remaining
  R->>DB: 歸他、待審、自己沒有還沒送出的，依清單順序的第一個
  alt 有
    S-->>Client: 200：disputed，下一個單位與它的標記員（可能排在前面）
  else 沒有
    S-->>Client: 200：disputed，下一個是 null，另說有沒有被自己擋住的
  end
```

### Scenario: 受審的答案改過，審核就送不出去

檢查之後、鎖住之前才改的那一種。

```mermaid
sequenceDiagram
  participant V as 審核員
  participant A as 標記員
  participant S as ReviewSubmissionService
  participant DB
  V->>S: PUT，看的是第 1 版
  S->>DB: 只讀：現在是第 1 版
  A->>DB: 鎖住名額；第 2 版；COMMIT
  S->>DB: 鎖住任務、成員資格、名額、單位
  S->>DB: 另一句：現在是第 2 版
  S->>DB: ROLLBACK
  S-->>V: 409 REVIEW_ANSWER_CHANGED
```

### Scenario: 別的分頁送出過就不再寫入

```mermaid
sequenceDiagram
  participant B as 第二個分頁
  participant S as ReviewSubmissionService
  participant DB
  Note over DB: 第一個分頁已送出第 1 次審核
  B->>S: PUT，看到的是第 0 次
  S->>DB: 只讀：他最近一次送出的內容
  alt 內容完全相同
    S-->>B: 200：現在的狀態，沒有寫入
  else 不同
    S-->>B: 409 REVIEW_SUBMISSION_CONFLICT，沒有拿任何鎖
    B->>S: GET 單位
    S-->>B: 200：定稿卡，或自己送出的內容
  end
```

### Scenario: 當事人改判為全部通過就定稿

```mermaid
sequenceDiagram
  participant Client
  participant S as ReviewSubmissionService
  participant DB
  Client->>DB: GET 單位：own_dispute，自己送出的那一份與它的記號
  Client->>S: PUT：全部通過，看到的是第 1 次審核
  S->>DB: 鎖住；分支仍是 own_dispute；次數仍是 1
  S->>DB: 第 2 份修訂；次數 2、時間、定稿時間；歷程
  S-->>Client: 200：finalized
  Client->>DB: GET 單位：finalized，route 是 revised，責任鏈有曾經爭議的那幾項
```

### Scenario: 開著時才輪到自己標就不能送出

```mermaid
sequenceDiagram
  participant Client
  participant S as ReviewSubmissionService
  participant DB
  Note over DB: 那一筆剛改派給他標記
  Client->>S: PUT 送出審核
  S->>DB: 只讀：他的帳號有沒有同一筆還沒送出的
  S-->>Client: 409 REVIEW_OWN_ITEM_PENDING，沒有答案
  Note over DB: 沒有修訂、沒有歷程；決策草稿還在
```

### Scenario: 定稿卡的微型歷程

```mermaid
sequenceDiagram
  participant Client
  participant U as ReviewUnitReader
  participant R as SentReviewReader
  participant H as HistoryReader
  participant K as conflict_chain
  Client->>U: GET 已定稿的單位
  Note over U: 自己還沒送出同一筆的，在 locate 就 409
  U->>R: read
  R->>H: settled_chain
  H-->>R: 送出與審核的事件，含快照
  R->>K: 曾經是爭議項的各一列
  R-->>U: route、責任鏈（沒有理由與值）、剩餘量
  U-->>Client: 200
```

## 測試

整合測試用真的路由與兩種資料庫。

| 驗什麼                                                                                                                                                                                            | 檔案                                                                            |
| :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :------------------------------------------------------------------------------ |
| 檢查與結果的整張表；一種或多種輸出類型；實體與關係合併；虛構的輸出類型；和前端同一份案例檔                                                                                                        | `BT/unit/task/test_review_outcome.py`                                           |
| 送出：S177、S212、S216、S221；寫入的五樣一起成立或一起沒有；拒絕的先後與「不必等別人的寫入」；`annotation_record` 與成員資格的 `updated_at` 不變                                                  | `IT/test_review_submission.py`                                                  |
| 改判：第二份修訂、次數、個數；離冊與重新加入的人不行；不在修改狀態的舊請求                                                                                                                        | `IT/test_review_change.py`                                                      |
| 重送：回應遺失、結束回合的那一次（`assert_last_action_replays`）、正式標記結案之後                                                                                                                | `IT/test_review_submission_replay.py`                                           |
| 同時發生的整張表；最後兩個只結束一次                                                                                                                                                              | `IT/test_review_submission_race.py`、`test_review_submission_race_members.py`   |
| 下一個與剩餘量：S180、S185；爭議中的不算；被自己擋住的                                                                                                                                            | `IT/test_review_actionable.py`                                                  |
| 定稿卡：責任鏈、別的審核員、離冊的人                                                                                                                                                              | `IT/test_review_final_card.py`、`BT/unit/task/test_conflict_chain.py`           |
| 回合：03-03-S197、S202、S329；`assert_review_counts_hold`                                                                                                                                         | `IT/test_review_round_end.py`                                                   |
| 數字：03-03-S174、S326                                                                                                                                                                            | `IT/test_review_numbers.py`                                                     |
| 換人：S367、S425；刪除帳號 06-01-S77                                                                                                                                                              | `IT/test_review_submission_members.py`                                          |
| 誰送得出去：每一種人一次；只看作用角色 06-02-S45                                                                                                                                                  | `IT/test_review_submission_access.py`                                           |
| 任務的更新時間：標記員的卡片順序、任務列表的更新時間、回合結束時才更新、成員異動照舊更新                                                                                                          | `IT/test_closing_action_task_time.py`                                           |
| **隔離**：只差切分與答案的兩份資料集，送出、每一種拒絕、定稿卡逐字相同；試標時全部通過與有爭議，標記員每一個端點逐字相同；決策、理由與答案帶記號，別人的端點與 log 都找不到；各有一定要失敗的反例 | `IT/test_review_submission_isolation.py`                                        |
| 外洩掃描：`updateReviewSubmission` 登記進 `BT/support/leak_calls.py`；`MAY_SELECT` 只替它與 `getReviewWorkspaceUnit` 放行送出過的 `decision_payload`，反例：左欄、外框與存草稿取它都要被抓到      | `BT/integration/test_dataset_leak_scan.py`、`BT/unit/test_leak_scan_rules.py`   |
| 靜態檢查：修訂的 model 只由 `review_revisions.py` 匯入，它只由 `review_submission.py`、`sent_review.py` 用；標記員的讀取用不到                                                                    | `BT/lint/test_review_readers.py`（#1228 建）                                    |
| 歷程的新用途：沒有定稿就是空的；全部組合                                                                                                                                                          | `BT/unit/task/test_history_visibility.py`、`IT/test_history_reader_reviewer.py` |
| 重跑用準備資料驗過的：#1319 的 9 條與它的並行檔、#1327 標明的幾則                                                                                                                                 | 各自的檔案；`BT/support/review_units.py` 的 `send_review` 改成呼叫真的端點      |
| 遷移                                                                                                                                                                                              | `BT/integration/test_review_dispute_count_migration.py`                         |
| 大量                                                                                                                                                                                              | `IT/test_review_submission_volume.py` 與量測腳本                                |

`review_outcome.py`、`conflict_chain.py`、`service/review_submission.py`、`service/sent_review.py`、`repository/review_revisions.py` 加進 `critical-coverage.json` 的 `answer-isolation`。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`

| 節                              | 異動 | 摘要                             |
| :------------------------------ | :--- | :------------------------------- |
| §04-02 送出審核與定稿（規劃中） | 新增 | 規則、上鎖的順序、類別圖、時序圖 |
| §決策紀錄                       | 新增 | 一列                             |

`error-codes.mdx`、`endpoint-authorization.mdx` 的異動見 `api-contract.md`。

## 資料模型異動

- 字典：`docs/diagrams/architecture/data-table-dictionary.mdx`
- ER：`docs/diagrams/architecture/database-schema.er.json`

| 表                                      | 異動                                   | 欄位／索引                                       | 波及的表 | Alembic migration 可逆                                                             | SQLite 與 PostgreSQL 的差異                                                                                                                           |
| :-------------------------------------- | :------------------------------------- | :----------------------------------------------- | :------- | :--------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `annotation_review_submission_revision` | 加一欄；定出 `decision_payload` 的結構 | `dispute_count` `integer` NOT NULL，伺服器預設 0 | 無       | 沒有任何修訂時可以：拿掉那一欄。**有修訂時拒絕降版**，不然再升版時個數會靜靜變成 0 | 兩種都是原生的加一欄，不重建表，只能追加的觸發器不受影響。CHECK 不加在資料庫：SQLite 拿掉有 CHECK 的欄位要重建表，觸發器就要重做；大於等於 0 由程式守 |

- 接在當時唯一的 head 之後。現在是 `f4b7d2c81e63`；PR #1485 會先加 `b7e2c94d1a60`，1.1 重看
- 上線時這張表是空的，因為之前沒有人寫，不必補資料
- 單位、草稿、歷程、任務與成員資格都不改結構

## 給使用者的介面說明

本次無共用元件異動（`app/core/` 不改）。

## 權限檢查點

| 規則                                                                            | 在哪裡成立                                                                                         |
| :------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------- |
| 審核員的 `annotation.review`；PRD「04 標記清單與標記工作區（審核與仲裁）」`R/E` | `require_acting_permission(REVIEW_GRANT)`（#1228），只看路徑上的作用角色；專案負責人那一格不會頂替 |
| 等鎖時失去身分                                                                  | `ClosingActionRunner` 鎖住任務之後再查一次                                                         |
| **只有指派給他的人**：單位歸他現在的成員資格、在名冊上、狀態可以寫              | 第 3、9 步，鎖住之後再一次                                                                         |
| **自己還沒送出同一筆的不行**                                                    | 第 2、13 步，以帳號判斷，先於單位的任何事實                                                        |
| **答案改過就不行**                                                              | 第 5、13 步                                                                                        |
| 看得到自己送出的                                                                | 修訂的提交者是他的**帳號**；別人在爭議中時拿不到                                                   |

## 給後面的單

| 單                  | 用什麼                                                                      | 要加什麼                                                                                                    |
| :------------------ | :-------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------- |
| #1350               | 最新一份修訂當 B 側；`compare` 的 `item_key` 當爭議項的鍵；`conflict_chain` | 有票之後擋改判（第 9 步）；可處理的第二順位；`route` 的新值；最終結果；`disputes_pending`；S255、S338、S365 |
| #1259               | 同上                                                                        | 負責人裁定那一種定稿依據；S455 的 (2)                                                                       |
| #1258               | `ClosingActionRunner` 不再移動任務的更新時間                                | 審核員那幾列的三個數字，讀 `review_units`                                                                   |
| #1339、05-02、#1260 | 修訂的 `answer_changed`、理由                                               | —                                                                                                           |
| #740                | `after_all_reviewed(任務, 執行, 成員資格)`：commit 之後，至少一次           | 通知                                                                                                        |

**#1350 之前爭議沒有出口**，除了改判。這兩張之間不發布版本，寫進 `CHANGELOG.md` 的升版事項。

## 待決

沒有。
