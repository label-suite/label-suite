# System Design

> **暫停（2026-12-23）**：草稿已寫完，還缺和 `ui-design.md` 對欄位、規劃審閱，以及 #1352 的字面；改自己的審核時存不存草稿（N6）還沒有人確認。

本文件是 change `annotation-review-submission`（issue #1229）的後端設計，脈絡基準是同目錄的 `system-analysis.md`，用詞也照它；它的六題待決都已決定（見[§待決](#待決)）。端點的欄位在 `api-contract.md`，畫面在 `ui-design.md`。這是預先規劃，還沒有程式。

接在 #1327（單位、修訂、狀態）、#1228（讀一個單位、比對）與 #1319（標記員那一側的鎖）之後，也用到 #774 的歷程、#1317 的作答檢查與 #1147 已落地的收尾動作。它們實作後改了名稱就跟著改。仲裁與負責人裁定在 #1350、#781、#1259。

## 決定

| #   | 決定                                                                                    | 沒選的做法                 | 這樣做的代價                                                                                                        |
| :-- | :-------------------------------------------------------------------------------------- | :------------------------- | :------------------------------------------------------------------------------------------------------------------ |
| N1  | **一個寫入端點** `updateReviewSubmission`，第一次送出與改判都用它                       | 改判另開端點               | 請求要帶「看到的是第幾次審核」。換到檢查、寫入、歷程只有一條路                                                      |
| N2  | 整筆在 `ClosingActionRunner.run` 裡，重送由它的 `replay` 回答                           | 自己管交易                 | 同一個任務的審核一個接一個成立。換到「最後兩件同時做完」只結束一次，不必另外證明                                    |
| N3  | 請求帶兩個記號：**看的是哪一版答案**、**看到的是第幾次審核**                            | 只帶答案的版本             | 多一個欄位。少了它，舊視窗會把改判過的內容蓋掉，也擋不住「不在修改狀態卻送出」（規格 §當事審核員重入 第 10、11 條） |
| N4  | 有沒有改過、會不會定稿、有幾個爭議項，由平台在送出時用 #1228 的 `compare` 算            | 相信畫面送來的             | 每次多比對一次                                                                                                      |
| N5  | 爭議項的**個數**存成修訂的一欄，項目仍每次推導                                          | 放在 JSON 裡；不存         | 一個 migration，加一欄。放在 JSON 裡的話，整個任務的合計在兩種資料庫要兩種寫法                                      |
| N6  | 修改自己的審核時**不存決策草稿**，內容只留在頁籤裡                                      | 存草稿、再按「修改」時還原 | 改到一半重新整理就沒了，瀏覽器會先問。規格要「修改」一律從他自己送出的那一份開始，存了也不能用                      |
| N7  | 「可處理」是 `ReviewerShareRepository` 的**一段條件**，下一個單位與剩餘量是它的兩個結果 | 各算各的                   | 沒有                                                                                                                |
| N8  | 定稿卡的責任鏈從歷程推，經 `HistoryReader` 的**一種新用途**                             | 從審核的修訂表拼           | #774 的 `level_for` 多一列。不這樣做的話，別的審核員只看得到「誰、什麼時候、什麼動作」，說不出是哪一項              |

## 分層與類別

都在 `backend/app/modules/task/`。

| 層              | 檔案                                                                 | 狀態 | 做什麼                                                                           |
| :-------------- | :------------------------------------------------------------------- | :--- | :------------------------------------------------------------------------------- |
| Router、Schemas | `router/review_workspace.py`、`schemas/review_workspace.py`（#1228） | 修改 | 一個 `PUT`；單位的回應多四個欄位                                                 |
| Service         | `service/review_submission.py`                                       | 新增 | `ReviewSubmissionService.submit`：交易之前的檢查、交給收尾動作、成立之後讀下一個 |
| Service         | `service/review_workspace.py`（#1228）                               | 修改 | 自己送出的審核、走過的路、定稿卡的責任鏈與剩餘量                                 |
| Service         | `service/history_reader.py`、`history_visibility.py`（#774）         | 修改 | `settled_chain`：只給已定稿的單位                                                |
| Service         | `service/workload.py`（#1327）                                       | 修改 | 待仲裁的個數換成真的                                                             |
| Service         | `service/review_events.py`                                           | 新增 | `after_review_submitted`：#740 的接點，現在只記一行 log                          |
| 純函式          | `review_outcome.py`                                                  | 新增 | 檢查、每一種有沒有改過、定稿或爭議、個數；修訂的內容                             |
| 純函式          | `conflict_chain.py`                                                  | 新增 | 由歷程的事件排出每一項的責任鏈                                                   |
| Repository      | `repository/review_units.py`（#1327）                                | 修改 | `record_review`、`disputes_pending`                                              |
| Repository      | `repository/review_revisions.py`                                     | 新增 | `add`、`latest`。修訂的 model 只准它 import                                      |
| Repository      | `repository/reviewer_share.py`（#1228）                              | 修改 | `actionable`                                                                     |
| Models          | `models/review_revisions.py`（#1327）                                | 修改 | 多 `dispute_count`                                                               |
| 設定            | `frontend/nginx.conf`                                                | 修改 | 這個路徑的 body 上限同標記員的送出                                               |

**沿用**：`ClosingActionRunner`、`RoundCompletion`；#1317 的 `check_answer`、`work_timing`、`touch_membership`、讀 body 的上限；#1228 的 `compare`、`ReviewViewerReader`、`answer.revision`；#1327 的 `lock_unit`、`ReviewDraftRepository.invalidate`；#774 的 `record_history`。**搜過**：`main` 沒有審核的寫入；「下一個」只有標記員那一側的，規則不同，規格也明寫不得沿用。`app/core/` 不改，不加 `ignore_imports`。

```mermaid
classDiagram
  direction LR
  class update_review_submission {
    <<router>>
  }
  class ReviewSubmissionService {
    <<service，新增>>
    +submit(grant AccessGrant, run_type RunType, unit_id str, request ReviewSubmissionRequest) ReviewSubmissionData
  }
  class ClosingActionRunner {
    <<service，#1147，不改>>
    +run(action ClosingAction, write Callable, *, replay Callable) T
  }
  class review_outcome {
    <<純函式，新增>>
    +review_outcome(sent Sequence~SentDecision~, annotator Sequence~Output~, rules AnswerRules, item AnsweringContent) ReviewOutcome
  }
  class ReviewOutcome {
    <<value object>>
    +problems tuple~ReviewProblem~
    +payload dict
    +settled bool
    +dispute_count int
    +events tuple~HistoryItem~
  }
  class conflict_chain {
    <<純函式，新增>>
    +conflict_chain(events Sequence~HistoryRow~, forms Mapping~str, AnswerForm~) tuple~Conflict~
  }
  class ReviewUnitRepository {
    <<repository，#1327，修改>>
    +record_review(run LockedRun, assignment_id UUID, *, settled bool) int
    +disputes_pending(task_id UUID) int
  }
  class ReviewRevisionRepository {
    <<repository，新增>>
    +add(run LockedRun, values RevisionValues) UUID
    +latest(assignment_id UUID) RevisionRow | None
  }
  class ReviewerShareRepository {
    <<repository，#1228，修改>>
    +actionable(viewer ReviewViewer, run_id UUID, user_id UUID) Actionable
  }
  class Actionable {
    <<value object>>
    +count int
    +next_unit UUID | None
    +has_blocked bool
  }
  class HistoryReader {
    <<service，#774，修改>>
    +settled_chain(viewer HistoryViewer, assignment_id UUID) tuple~HistoryRow~
  }
  class AnnotationReviewRevision {
    <<model，#1327，加一欄>>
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
  ReviewSubmissionService --> ReviewUnitRepository
  ReviewSubmissionService --> ReviewRevisionRepository
  ReviewSubmissionService --> ReviewerShareRepository
  review_outcome ..> ReviewOutcome
  ReviewerShareRepository ..> Actionable
  ReviewRevisionRepository --> AnnotationReviewRevision
  conflict_chain ..> HistoryReader : 讀它給的事件
```

## 檢查與結果

`review_outcome` 一次算完，擋下、寫入與後果都出自同一次。每一種輸出類型：

1. 送來的答案整理成要存的樣子，和標記員那一份 `compare`
2. **沒有改**：不再檢查答案
3. **有改**：用 #1317 的 `check_answer` 檢查，和標記員送出的差別只有「無法判定」不必有理由（Q93）

| 決策     | 空的答案                       | 沒有改                 | 有改                             |
| :------- | :----------------------------- | :--------------------- | :------------------------------- |
| 還沒選   | 擋：`decision_required`        | 同左                   | 同左                             |
| 通過     | 擋：`answer_required`          | 沒有爭議               | 每個差異一項                     |
| 修正     | 擋：`answer_required`          | 擋：`answer_unchanged` | 每個差異一項                     |
| 無法裁決 | **當作沒有改**，存標記員那一份 | 整個輸出類型一項       | 整個輸出類型一項；改過的答案照存 |

- 「空的」就是標記員的「還沒作答」：清單沒有任何一筆、缺維度、文字只有空白
- 無法裁決而清空時不能照存：#774 的快照不收還沒作答的內容，而這份內容本來就不會用到
- 通過的理由一律存空字串
- **全部**都是「通過、沒有改」才定稿；其他是爭議中，個數是上表的合計，一定大於 0
- 試標與正式標記用同一套。試標定稿不產生最終答案，正式標記的最終答案就是標記員那一份，**都不另存**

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

每一種輸出類型一項，依設定的順序；`answer` 是審核員的整份答案，沒有改也存，所以改判時能從他自己的那一份開始。和 `answer_version` 指的那一版標記答案合起來，就是規格要保留的三份（S216）：原始的、修正後的，差異每次推導。

## 送出時

### 交易之前

| 順序 | 做什麼                                               | 不成立時                             |
| ---: | :--------------------------------------------------- | :----------------------------------- |
|    1 | 授權（#1228 同一套）                                 | `401`、`403`、`404`                  |
|    2 | 讀 body 與形狀                                       | `413`、`422`                         |
|    3 | 單位在現在看的那一次執行裡；自己沒有同一筆還沒送出的 | `404`、`409 REVIEW_OWN_ITEM_PENDING` |
|    4 | 讀標記員送出的那一份；版本就是請求帶的那一版         | `409 REVIEW_ANSWER_CHANGED`          |
|    5 | `review_outcome`，在另一個執行緒                     | `400 REVIEW_INVALID`                 |

第 3、4 步在這裡只是早一點說，交易裡都會再問一次。結束讀取的交易之後，才開始寫入。

### 交易裡

由 `ClosingActionRunner` 先做：鎖住任務（寫入）、他現在仍有審核員身分、`replay`、那一次執行仍在進行。然後是 `write`，每一步是新的一句：

| 順序 | 做什麼                                                       | 不成立時                         |
| ---: | :----------------------------------------------------------- | :------------------------------- |
|    6 | 更新自己成員資格的 `last_activity_at`，`updated_at` 寫回原值 | `404`                            |
|    7 | 鎖住名額，`FOR UPDATE`                                       | `404`                            |
|    8 | 自己沒有同一筆還沒送出的                                     | `409 REVIEW_OWN_ITEM_PENDING`    |
|    9 | `lock_unit`                                                  | `404`                            |
|   10 | 單位歸他，而送出過幾次和請求帶的不同                         | `409 REVIEW_SUBMISSION_CONFLICT` |
|   11 | 分支是 `reviewable` 或 `own_dispute`                         | `409 REVIEW_UNIT_NOT_REVIEWABLE` |
|   12 | 標記員那一份的識別碼與版本就是請求帶的                       | `409 REVIEW_ANSWER_CHANGED`      |
|   13 | 新增修訂；單位的次數加一、時間；要定稿時同時寫 `settled_at`  | 例外：整筆退回                   |
|   14 | 他在這個單位的決策草稿失效                                   | 同上                             |
|   15 | `record_history`：每一種輸出類型一筆，來源是這份修訂         | 同上                             |

之後由它檢查試標的回合是不是做完了，一起 commit。`write` 的時間都用同一個 `now`，所以送出就定稿時 `settled_at` 等於 `reviewed_at`。

- **上鎖的順序**：任務 → 自己的成員資格 → 名額 → 單位，和 #1317、#1327、#1319 要求的相同。第 6 步是不改鍵的 `UPDATE`，拿到的就是不擋外鍵檢查的那一種；第 13 到 15 步新增的列只指向已經鎖住的列，不必再等誰
- **不碰 `annotation_record`**，所以標記員看不出審核的時刻（#1319 要求的第 5 條）
- **SQLite** 的第一句是鎖任務的寫入，之後讀到的就是最新的

### 重送

`replay` 在「那一次執行還在不在進行」之前：讓回合結束的那一次，重送時回合已經不在進行中。

- 單位歸他、最新的一份修訂和這次整理後的內容相同（決策、理由、答案，與看的那一版答案）→ 當成同一次，回現在的結果，什麼都不寫。不看第幾次審核的記號
- 不同就往下走，由第 10 步回衝突
- 起算時間與耗時不比，用原本的

### 同時發生

| 同時                     | 結果                                                                                                     |
| :----------------------- | :------------------------------------------------------------------------------------------------------- |
| 標記員改過再送           | 都要同一個名額。標記員先：版本不符，審核不寫入（S409）。審核先：標記員得到鎖的原因（#1319）              |
| 同一個人的兩個視窗       | 任務的鎖讓它們一前一後。內容相同是重送；不同，後面那一個在第 10 步被擋，畫面換成單位現在的樣子（待決 4） |
| 兩位審核員做完最後兩個   | 回合恰好結束一次、IAA 恰好排入一次（#1147）                                                              |
| 他被停用或移除、單位改派 | 都先鎖任務。停用先：`404` 或分支不符。送出先：那個單位不再換人（S367、S425）                             |
| 那一筆改派給他標記       | #1258 的改派也先鎖任務，第 8 步看得到（S388）；草稿沒有動                                                |
| 存決策草稿               | 草稿只鎖單位。它先：送出後一起失效。送出先：草稿得到 `409`，不會留下新的                                 |

## 改自己的審核

| 能不能 | 條件                                                             |
| :----- | :--------------------------------------------------------------- |
| 可以   | 分支是 `own_dispute`：爭議中、他的帳號審過、在名冊上、單位仍歸他 |
| 不行   | 已定稿；離冊；被移除之後重新加入（單位不再歸他，Q92）            |
| 之後   | 有任何仲裁票就不行，由 #1350 在第 11 步加一個條件                |

- 走的就是上面同一條路，內容從頭檢查、從頭比對
- **舊的那一份留著**，新的一份是下一個版本；單位記的是最新一次的次數與時間。狀態、個數與「已送出的審核」只看最新一份
- 全部改成通過而且沒有改答案 → 定稿（S244）。其他仍是爭議中，個數照新的一份
- 內容和上一次完全相同 → 重送，不寫，不多一份歷程
- 已完成的單位數與進度的分子**不變**：同一個單位只算一次
- 不存草稿（N6）。頁籤裡改到一半的內容，關閉時照 #1228 的規則詢問

## 送出之後

`actionable`：這一次執行裡，**歸他而且待審、自己沒有同一筆還沒送出的**。依清單順序、名額順序：`count` 是筆數，`next_unit` 是第一個，`has_blocked` 是有沒有因為自己還沒送出而不算的。

- 成立之後另開讀取算，不佔著任務的鎖。算不出來時請求是 `500`，審核已經成立；再送一次是重送
- 爭議中而他有仲裁資格的**現在不算**，由 #1350 加成第二順位（待決 5）。改這一處，下一個、剩餘量、#776 的快速審核與 #736 就一起變
- 回應不說回合有沒有結束

## 定稿之後看到什麼

- **走過的路** `route`：次數是 1 而且一送出就定稿是 `direct`；改判才定稿是 `revised`。兩者都是 `settled_at` 等於 `reviewed_at`。#1350、#1259、#781 各加自己的值
- **最終結果**：這兩種都是標記員那一份，就是回應裡既有的 `answer.outputs`。會不同的那幾種由 #1350 之後加
- **責任鏈**：`settled_chain` 給事件，`conflict_chain` 以標記員送出的快照與每一次審核的快照 `compare`，曾經是爭議項的各一列，依序是標記員、每一次審核。`direct` 一定是空的
- `settled_chain` 的規則是 #774 `level_for` 的一列新用途：**單位已定稿**、檢視者是審核員、自己沒有同一筆還沒送出的 → 內容；「已存草稿」不給；單位沒有定稿 → 什麼都不給。理由雖然在事件裡，定稿卡不輸出
- 剩餘量就是 `actionable`，讀單位時也給，不限剛送出之後（S184）

## 哪些數字跟著變

| 數字                                             | 怎麼成立                                                                                                               |
| :----------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------- |
| 單位狀態、概覽的待審與爭議、審核負荷、工作區進度 | 都由單位那一列推，#1327、#1228 已經接好；本單不寫                                                                      |
| 爭議池「N 項待仲裁」                             | `disputes_pending`：任務指著的那一輪裡，爭議中單位最新一份修訂的 `dispute_count` 合計。之後由 #1350、#781 扣掉已裁定的 |
| 成員進度表裡審核員的三個數字                     | #1258 先合併時由本單填：已送出、待審、合計，範圍是那張表看的那一次執行；本單先時由它自己填                             |
| 審核員儀表板、被修改率、IAA                      | #736、05-02。每一種有沒有改過在修訂裡                                                                                  |

## 標記員與別人看得出什麼

| 誰                     | 收到什麼                                                                    |
| :--------------------- | :-------------------------------------------------------------------------- |
| 標記員                 | 只有 #1319 給的原因。試標在回合結束之前，全部通過與有爭議收到的東西逐字相同 |
| 其他審核員，爭議中     | 狀態，沒有決策、理由與修正值                                                |
| 其他審核員，已定稿     | 定稿卡：答案、走過的路、責任鏈裡的姓名、時間與動作；沒有理由                |
| 自己還沒送出同一筆的人 | `409`，什麼都沒有；送出審核也一樣                                           |

- 送出、拒絕、定稿卡與剩餘量都不讀標準答案與切分（Hard Rule 6）
- 檢查、比對與卡片只看輸出類型清單登錄的形狀與規則（Hard Rule 5）
- log 只有任務、執行、單位與結果，沒有決策、理由與答案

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
  S->>DB: 單位、標記員那一份、題目
  S->>O: 檢查與結果
  alt 有還沒決策、空的、沒有改的
    S-->>Client: 400 REVIEW_INVALID，列出是哪幾種
  end
  S->>C: run(write, replay)
  C->>DB: 鎖住任務；仍是審核員；不是重送；執行仍在進行
  C->>DB: 自己的成員資格、名額、單位；再確認一次
  C->>DB: 修訂、單位（含定稿時間）、草稿失效、歷程
  opt 試標而且沒有剩下的
    C->>DB: 回合結束，任務等待 IAA 確認
  end
  C->>DB: COMMIT
  S->>DB: actionable
  S-->>Client: 200：finalized、剩餘量。沒有說回合結束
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
  S->>R: actionable
  R->>DB: 歸他、待審、自己沒有還沒送出的，依清單順序的第一個
  alt 有
    S-->>Client: 200：disputed，下一個單位與它的標記員（可能排在前面）
  else 沒有
    S-->>Client: 200：disputed，下一個是 null，另說有沒有被自己擋住的
  end
```

### Scenario: 受審的答案改過，審核就送不出去

```mermaid
sequenceDiagram
  participant V as 審核員
  participant A as 標記員
  participant S as ReviewSubmissionService
  participant DB
  V->>S: PUT，看的是第 1 版
  S->>DB: 交易之前讀到第 1 版
  A->>DB: 鎖住名額；第 2 版；COMMIT
  S->>DB: 鎖住任務、名額
  S->>DB: 另一句：現在是第 2 版
  S->>DB: ROLLBACK
  S-->>V: 409 REVIEW_ANSWER_CHANGED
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
  S->>DB: 他的帳號有沒有同一筆還沒送出的
  S-->>Client: 409 REVIEW_OWN_ITEM_PENDING，沒有答案
  Note over DB: 沒有修訂、沒有歷程；決策草稿還在
```

### Scenario: 定稿卡的微型歷程

```mermaid
sequenceDiagram
  participant Client
  participant S as ReviewWorkspaceService
  participant H as HistoryReader
  participant K as conflict_chain
  Client->>S: GET 已定稿的單位
  S->>H: settled_chain
  alt 自己還沒送出同一筆
    S-->>Client: 409
  else
    H-->>S: 送出與審核的事件，含快照
    S->>K: 曾經是爭議項的各一列
    S-->>Client: 200：答案、route、責任鏈、剩餘量
  end
```

## 測試

整合測試用真的路由與兩種資料庫，路徑在 `backend/tests/`；PostgreSQL 的同時發生用兩條真的連線，SQLite 用磁碟上的檔案。

| 驗什麼                                                                                                                                                                  | 檔案                                                                                                                |
| :---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------ |
| 檢查與結果的整張表；一種或多種輸出類型；實體與關係合併；虛構的輸出類型                                                                                                  | `unit/task/test_review_outcome.py`；後果提示和前端跑同一份案例檔 `contracts/review_outcome_cases.json`（S190–S197） |
| 送出：S174–S177、S207、S212、S216、S221、S388、S409；寫入的六樣一起成立或一起沒有                                                                                       | `integration/task/test_review_submission.py`                                                                        |
| 改判：S243、S244；第二份修訂、次數、個數；離冊與重新加入的人不行；不在修改狀態的舊請求                                                                                  | `integration/task/test_review_change.py`                                                                            |
| 重送：回應遺失、結束回合的那一次、內容不同的第二個視窗                                                                                                                  | `integration/task/test_review_submission_replay.py`                                                                 |
| 同時發生的整張表；沒有死結；最後兩個只結束一次（`tests/support/closing.py` 的共用檢查）                                                                                 | `integration/task/test_review_submission_race.py`                                                                   |
| 下一個與剩餘量：S178–S187；爭議中的不算                                                                                                                                 | `integration/task/test_review_actionable.py`                                                                        |
| 定稿卡：S206、S233、S234、S339；別的審核員、離冊的人（S332）                                                                                                            | `integration/task/test_review_final_card.py`、`unit/task/test_conflict_chain.py`                                    |
| 數字：03-03-S174、S326、S329；爭議池；`assert_review_counts_hold`；重跑 S197、S202                                                                                      | `integration/task/test_review_numbers.py`                                                                           |
| 換人：S367、S425；刪除帳號 06-01-S77；只看作用角色 06-02-S45                                                                                                            | `integration/task/test_review_submission_members.py`                                                                |
| `updated_at` 不被動到；`annotation_record` 逐欄不變                                                                                                                     | `integration/task/test_review_submission.py`                                                                        |
| **隔離**：只差切分與答案的兩份資料集，送出、每一種拒絕、定稿卡逐字相同；標記員在試標看不出結果；決策、理由與答案帶記號，別人的端點與 log 都找不到；各有一定要失敗的反例 | `integration/task/test_review_submission_isolation.py`                                                              |
| 歷程的新用途：沒有定稿就是空的；全部組合                                                                                                                                | #774 的 `test_history_visibility.py` 加一組                                                                         |
| 重跑用準備資料驗過的：#1319 的 9 條、#1327 標明的幾則                                                                                                                   | 各自的檔案，把 `tests/support/review_units.py` 的替身換成真的送出                                                   |
| 大量：20 萬個單位的試標，一次送出多久、拿著任務的鎖多久                                                                                                                 | `integration/task/test_review_submission_volume.py`；量測並記下                                                     |

`review_outcome.py`、`conflict_chain.py`、`service/review_submission.py` 加進 `critical-coverage.json` 的答案隔離。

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

| 表                                      | 異動                                   | 欄位／索引                                       | 波及的表 | Alembic migration 可逆             | SQLite 與 PostgreSQL 的差異                                                                                           |
| :-------------------------------------- | :------------------------------------- | :----------------------------------------------- | :------- | :--------------------------------- | :-------------------------------------------------------------------------------------------------------------------- |
| `annotation_review_submission_revision` | 加一欄；定出 `decision_payload` 的結構 | `dispute_count` `integer` NOT NULL，伺服器預設 0 | 無       | 可以：拿掉那一欄。個數能從內容重算 | 兩種都是原生的加一欄，不重建表，只能追加的觸發器不受影響。CHECK 不加在資料庫，因為 SQLite 拿掉有 CHECK 的欄位要重建表 |

- 接在當時的 head 之後。上線時這張表是空的，因為之前沒有人寫，不必補資料
- 單位、草稿、歷程與成員資格都不改結構

## 給使用者的介面說明

本次無共用元件異動（`app/core/` 不改）。

## 權限檢查點

| 規則                                                                            | 在哪裡成立                                                                                         |
| :------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------- |
| 審核員的 `annotation.review`；PRD「04 標記清單與標記工作區（審核與仲裁）」`R/E` | `require_acting_permission(REVIEW_GRANT)`（#1228），只看路徑上的作用角色；專案負責人那一格不會頂替 |
| 等鎖時失去身分                                                                  | `ClosingActionRunner` 鎖住任務之後再查一次                                                         |
| 單位歸他、在名冊上、狀態可以寫                                                  | 交易第 10、11 步                                                                                   |
| 先送出自己的                                                                    | 第 3、8 步，以帳號判斷                                                                             |
| 看得到自己送出的                                                                | 修訂的提交者是他的**帳號**；別人在爭議中時拿不到                                                   |

## 給後面的單

| 單                  | 用什麼                                                                      | 要加什麼                                                                                                      |
| :------------------ | :-------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------ |
| #1350、#781         | 最新一份修訂當 B 側；`compare` 的 `item_key` 當爭議項的鍵；`conflict_chain` | 有票之後擋改判（第 11 步）；`actionable` 的第二順位；`route` 的新值；最終結果；待仲裁的個數扣掉已裁定的；S255 |
| #1259               | 同上                                                                        | 負責人裁定那一種定稿依據                                                                                      |
| #1339、05-02、#1260 | 修訂的 `answer_changed`、理由                                               | —                                                                                                             |
| #740                | `after_review_submitted(任務, 執行, 審核員)`：commit 之後，不得丟例外       | 通知                                                                                                          |

**#1350 之前爭議沒有出口**，除了改判。這兩張之間不發布版本，寫進 `CHANGELOG.md` 的升版事項。

## 要請別的單改的

| 單           | 改什麼                                                                                                                                         |
| :----------- | :--------------------------------------------------------------------------------------------------------------------------------------------- |
| #774         | `level_for` 多一種用途 `settled`，`HistoryReader` 多 `settled_chain`；由本單改。它現在的表只給別的審核員事件列（R4），定稿卡需要輸出類型與快照 |
| #1228        | `own_dispute` 分支也要給實體清單，修改時才有得選；由本單改                                                                                     |
| #1229 的本文 | 刪掉「登錄交接處理器」「換掉負荷的來源」（#1327 已做），條數改 44                                                                              |

## 待決

沒有未決的。六題照決定：改判在本單、S338 給 #1350（維護者）；修正而沒改、清空的答案都擋下並指名，無法裁決不檢查；別的視窗送過不同的，不寫入並換成現在的樣子；#1350 之前爭議中的不算可處理；個數隨那一次審核存下。字面由 #1352 寫進規格頁。

規格有一處要請 #1352 一起看：§決策草稿 第 1 條與 S255 說修改自己的審核時會存草稿，§當事審核員重入 第 7 條說一律從他自己送出的那一份開始。本設計照後者，不存（N6）。S255 的「看不到」因此一定成立。
