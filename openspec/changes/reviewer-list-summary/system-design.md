# System Design

`TK/` 是 `backend/app/modules/task/`，`BT/` 是 `backend/tests/`，`IT/` 是 `BT/integration/task/`。以 #1229 合併後的程式為底；標「#1229」的現在在分支 `feat/annotation-review-submission`，本單只用、不改寫。

## 決定

| #   | 決定                                                                                                                                               | 沒有選的做法                                                                                                                  |
| :-- | :------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------- |
| S1  | 摘要、說明列與快速審核是審核員自己的三個端點；`getAnnotationTask` 與 `listAnnotationTasks` 不變                                                    | 在 `getAnnotationTask` 加欄位：它是標記員那一側的入口，靜態檢查不准它碰到整次執行的進度與審核。放寬檢查只為了少一個請求不值得 |
| S2  | 「可處理」只用 #1229 的 `remaining`、`next_actionable`；組成回應的那一段由 `review_submission.py` 搬到 `ReviewActionableReader`，三個呼叫端共用    | 各自組一次：count、hasBlocked 與 next 要在同一個快照，寫兩份遲早不一致                                                        |
| S3  | 單位的個數只用 `ReviewUnitRepository.state_counts`，回合完成的判斷也用它；覆蓋率與未定稿由純函式 `review_summary_rules.py` 算                      | 為摘要另寫一句：#1147 的完成條件與這裡會說不同的數                                                                            |
| S4  | 「每一筆都送出了」只用 `RunProgressRepository.slot_counts`，而且**單位全部定稿時才問**                                                             | 另寫一個條件：和試標完成、結案的判斷不同。每次都問：60 萬個名額時 SQLite 要幾秒，而平常答案用不到                             |
| S5  | 尚未送出的筆數用減的：執行的筆數 − 有單位的樣本 − 全部被排除的樣本                                                                                 | 逐筆問有沒有人送出：剛發布時 20 萬筆都要問一次                                                                                |
| S6  | IAA 用 `round_agreement`；多一個純函式把一輪的回合變成摘要要的那一種                                                                               | 在前端判斷：儀表板要再寫一次                                                                                                  |
| S7  | 最貴的那一句（單位的個數）一次收好幾次執行；端點只給一次。`ReviewSummaryReader` 收好幾個任務，回合與名額仍逐任務讀，要不要合成一句由 #736 量過再定 | 先只寫一次執行的：#736 的任務列會逐任務數整次執行                                                                             |

## 分層與類別

| 層         | 檔案                                                                                                                                                                                                                                                    | 狀態 | 做什麼                                                                                                                      |
| :--------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :--- | :-------------------------------------------------------------------------------------------------------------------------- |
| Router     | `TK/router/review_summary.py`                                                                                                                                                                                                                           | 新增 | `get_review_summary`、`list_unsubmitted_items`、`get_next_review_unit`；用既有的 `ReviewGrant`                              |
| Schema     | `TK/schemas/review_summary.py`                                                                                                                                                                                                                          | 新增 | 見 `api-contract.md`                                                                                                        |
| Service    | `TK/service/review_summary.py`                                                                                                                                                                                                                          | 新增 | `ReviewSummaryReader`：好幾個任務的個數、完成與 IAA，**儀表板也用它**；`ReviewSummaryService`：一個端點一個 `read_snapshot` |
| Service    | `TK/service/review_actionable.py`                                                                                                                                                                                                                       | 新增 | `ReviewActionableReader`：`remaining` 加 `next_actionable`，由呼叫端的快照讀                                                |
| Service    | `TK/service/review_submission.py`（#1229）                                                                                                                                                                                                              | 修改 | `_actionable` 改呼叫上面那一個，回應不變                                                                                    |
| 純函式     | `TK/review_summary_rules.py`                                                                                                                                                                                                                            | 新增 | 四項計數、覆蓋率、已完成、IAA 的哪一種；不讀資料庫                                                                          |
| Repository | `TK/repository/unsubmitted_items.py`                                                                                                                                                                                                                    | 新增 | 沒有人送出的樣本：筆數與一頁                                                                                                |
| Repository | `TK/repository/review_units.py`                                                                                                                                                                                                                         | 修改 | `state_counts` 多收好幾次執行，並扣掉被排除的，見 [§單位的個數](#單位的個數)                                                |
| 沿用，不改 | `ReviewerShareRepository`、`RunProgressRepository.slot_counts`、`TrialRoundRepository.rounds`、`round_agreement`、`effective_targets`、`annotator_work_rules.completion_rate`、`ReviewViewerReader`、`ItemTextReader`、`shows_ids`、`find_granted_task` | —    | 搜過 `app/core/` 與 `app/modules/task/`                                                                                     |

```mermaid
classDiagram
  direction LR
  class review_summary_router {
    <<router>>
  }
  class ReviewSummaryService {
    <<service>>
    +summary(grant AccessGrant, run_type RunType) ReviewSummaryData
    +unsubmitted(grant AccessGrant, run_type RunType, limit int, offset int) UnsubmittedItemPage
    +next_unit(grant AccessGrant, run_type RunType) ReviewQuickEntryData
  }
  class ReviewSummaryReader {
    <<service>>
    +read(tasks Sequence~AnnotationTaskRow~, run_type RunType | None) Mapping~UUID, ReviewSummary~
  }
  class ReviewActionableReader {
    <<service>>
    +read(viewer ReviewViewer, task_id UUID, run_id UUID) ReviewActionableData
  }
  class ReviewSubmissionService {
    <<service #1229>>
  }
  class ReviewUnitRepository {
    <<repository>>
    +state_counts(run_ids Collection~UUID~) Mapping~UUID, UnitStateCounts~
  }
  class RunProgressRepository {
    <<repository #1147>>
    +slot_counts(task_id UUID, run_id UUID) SlotCounts | None
  }
  class UnsubmittedItemRepository {
    <<repository>>
    +count(run_id UUID) int
    +page(run_id UUID, limit int, offset int) list~UnsubmittedItem~
  }
  class ReviewerShareRepository {
    <<repository #1229>>
    +remaining(viewer ReviewViewer, run_id UUID) Remaining
    +next_actionable(viewer ReviewViewer, task_id UUID, run_id UUID) ReviewUnitRow | None
  }
  class TrialRoundRepository {
    <<repository>>
    +rounds(task_id UUID) list~TrialRoundRow~
  }
  class AnnotationReviewUnit {
    <<model>>
    +assignment_id UUID
    +run_id UUID
    +dataset_item_id UUID
    +review_version int
    +settled_at datetime | None
  }
  review_summary_router --> ReviewSummaryService
  ReviewSummaryService --> ReviewSummaryReader
  ReviewSummaryService --> ReviewActionableReader
  ReviewSummaryService --> UnsubmittedItemRepository
  ReviewSubmissionService --> ReviewActionableReader
  ReviewSummaryReader --> ReviewUnitRepository
  ReviewSummaryReader --> RunProgressRepository
  ReviewSummaryReader --> TrialRoundRepository
  ReviewActionableReader --> ReviewerShareRepository
  ReviewUnitRepository --> AnnotationReviewUnit
```

## 單位的個數

`state_counts` 現在數一次執行裡全部的單位。`ReviewerShareRepository` 的每一段都扣掉被排除的名額，`ReviewProgressReader` 的說明也寫「沒有被排除的」，只有這一句沒有扣。現在還沒有任何動作會排除已送出的名額，所以數字相同；#1350、#1259 的「自資料集排除」一做出來，摘要就會比清單多。本單既然用它，就在這裡改對：

- 同一句加上和 `reviewer_share.py` 相同的「沒有被排除」條件，條件只寫在 `review_units.py` 一處，兩邊匯入
- 回合完成、結案與成員進度讀的是同一句，結果跟著對；它們的斷言不改，另加一則「已送出而後排除」的
- 一次可以收好幾次執行，`GROUP BY` 執行與狀態

## 徽章「已完成」

`review_summary_rules.is_completed(counts, slots)`：單位大於 0、待審與爭議中都是 0，**而且** `slot_counts` 的 `unassigned + unsubmitted` 是 0。前兩件不成立就不問名額。被排除的名額 `slot_counts` 本來就不算。

讀取的先後同 `RunProgressReader`：先名額、後單位；兩句在同一個 `read_snapshot`，不會各看到一半。

## 覆蓋率

直接用 `annotator_work_rules.completion_rate(離開待審的, 全部)`：四捨五入到小數一位，還有剩時最多 99.9。全部是 0 時不呼叫，回 0。標記員的完成率與這裡從此是同一條進位規則。

## IAA

`review_summary_rules.summary_agreement(targets, rounds)`：

1. 任務凍結的設定裡沒有任何一種輸出類型有門檻（`effective_targets`）→ `None`，不寫
2. 目前這一輪沒有 `iaa_status` 是 `done` 的回合 → `unavailable`
3. 取回合編號最大的那一個，交給 `round_agreement`
4. 任務只有一種輸出類型：有數值是 `value`，沒有是 `unavailable`
5. 好幾種：`passed`，帶 `met_count`、`threshold_count`

沒有目前這一輪（退回草稿）時是第 2 種。兩個標記階段取的是同一個回合。R2 計算失敗時取 R1。沒有任何一步看輸出類型的名稱（Hard Rule 5）。

## 尚未送出的樣本

**筆數**是三個數相減，每一個都只走索引的一段：

| 數                                 | 從哪裡                                                            |
| :--------------------------------- | :---------------------------------------------------------------- |
| 這次執行的筆數                     | `task_run.item_count`                                             |
| 有單位的樣本                       | `annotation_review_unit` 不重複的 `dataset_item_id`，扣掉被排除的 |
| 沒有單位、而且名額全部被排除的樣本 | 從 `task_annotation_exclusion` 出發，它很小                       |

**一頁**照 `task_run_item.list_position` 走，逐筆以相關子查詢問「沒有沒被排除的單位」與「還有沒被排除的名額」，不寫成合併。回傳識別碼、位置與一個名額（問用不用 `id` 命名要用）；編號由既有的 `shows_ids` 與 `ItemTextReader.label` 決定，和清單、左欄相同。

一則測試在每一種準備資料上，把減出來的筆數和逐筆問的結果比對。

## 快速審核

`next_unit` 在一個快照裡：再查一次任務與角色 → `ReviewViewerReader.viewer` → 這個階段沒有執行時 count 0、沒有 next → 否則 `ReviewActionableReader.read`。回應加上他自己的成員識別碼。不收篩選與搜尋，也不寫任何東西。

自己還沒送出的那幾筆由 #1229 的 `_owed` 扣掉；離冊的人 `_waiting` 一定不成立。#1350 把爭議中的加進同一處，這個端點與畫面不必改。

## 花多少

| 讀取           | 跟什麼一起變大                                         |
| :------------- | :----------------------------------------------------- |
| 摘要           | 整次執行的單位數（索引裡數一次）；全部定稿時再加名額數 |
| 尚未送出的筆數 | 整次執行的單位數                                       |
| 尚未送出的一頁 | 前面有幾筆已經送出：剛開始很快，快做完時最慢           |
| 快速審核       | 他自己待審的單位數                                     |

- 上限：每一次讀取 PostgreSQL 5 秒、SQLite 10 秒，和清單相同
- **只在 GitHub 的機器上量**，不在開發者的電腦：沿用 `scripts/measure-annotation-reads.mjs` 與 #1478 加的三種資料（20 萬筆、50 位成員；仲裁者；試標每筆 3 位、60 萬個名額），加三種讀取與三個時間點：剛發布一筆都沒送出、送到只剩最後 20 筆、全部送出而且定稿
- 每一句以一般的計畫與通用的計畫（`force_generic_plan`）各看一次，照 `BT/support/query_plans.py`；`IT/test_review_summary_volume.py` 比走過的列，不比秒數，PostgreSQL 那一輪不略過任何一則
- **部分索引的條件用 `app.core.db.constant` 寫進句子**（backend-agent-rules B5），不當參數送
- **名額的紀錄由名額自己去查**，照 #1229（`70f6bb1b0`）改好的 `slot_counts`：合併不比 `task_id`，執行以 `func.coalesce` 比對，並寫出「不是已放棄」讓索引用得上。本單新寫、把名額與紀錄合併的句子照同一個寫法；`slot_counts` 只用，不再改
- 超過上限就停下回報，不自己加索引、不存計數

## 關鍵情境

### Scenario: 任務摘要由狀態推導

```mermaid
sequenceDiagram
  participant Client
  participant Router
  participant Service as ReviewSummaryService
  participant Repository
  participant DB
  Client->>Router: GET review-summary
  Router->>Service: summary(grant, runType)
  Service->>Repository: 任務、角色與這個階段的執行
  Repository->>DB: 同一個快照
  Service->>Repository: state_counts(這次執行)
  Repository->>DB: 待審、爭議中、已定稿各幾個
  opt 單位大於 0 而且全部已定稿
    Service->>Repository: slot_counts
    Repository->>DB: 還有沒有沒送出的名額
  end
  Service->>Repository: rounds(任務)
  Repository->>DB: 這一輪的回合與存著的 IAA
  Note over Service: 純函式算覆蓋率、徽章、IAA 的哪一種
  Service-->>Router: ReviewSummaryData
  Router-->>Client: 200
```

### Scenario: 清單上的快速審核落在可處理的單位

```mermaid
sequenceDiagram
  participant Client
  participant Router
  participant Service as ReviewSummaryService
  participant Actionable as ReviewActionableReader
  participant Repository as ReviewerShareRepository
  participant DB
  Client->>Router: GET next-review-unit
  Router->>Service: next_unit(grant, runType)
  Service->>Actionable: read(viewer, task, run)
  Actionable->>Repository: remaining、next_actionable
  Repository->>DB: 歸他、待審、不必先送出自己的，照清單順序第一個
  Actionable-->>Service: count、hasBlocked、next
  Service-->>Router: 加上他的成員識別碼
  Router-->>Client: 200
```

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`

| 節                                          | 異動 | 摘要                               |
| :------------------------------------------ | :--- | :--------------------------------- |
| §04-01 審核員的任務摘要與快速審核（規劃中） | 新增 | 三個端點；個數、可處理、IAA 各一份 |
| §決策紀錄                                   | 新增 | 一列，標為規劃                     |

## 資料模型異動

本次無資料模型異動。

## 給使用者的介面說明

本次無共用元件異動。

## 權限檢查點

| 位置                                  | 檢查                                                                                                   |
| :------------------------------------ | :----------------------------------------------------------------------------------------------------- |
| `ReviewGrant`（Router，先於參數檢查） | 登入；路徑上的作用角色是審核員而且他現在有這個身分；任務發布過、沒有封存；平台開著 `annotation.review` |
| `find_granted_task`（快照裡）         | 授權之後才被移除或封存的，是 `404`                                                                     |
| `ReviewViewer`                        | 只認登入的帳號；網址的 `reviewer_id` 不送給平台                                                        |

- 標記員到不了這三個端點（`404`）。`BT/lint/test_annotation_list_readers.py` 的 `REVIEW` 加本單的檔案：標記員的讀取碰到就失敗
- 回應只有個數、比例、一致性與樣本編號。沒有單位歸誰、誰審了幾個、誰還沒送出、答案、理由、標準答案或測試集的任何記號
- **兼任標記員、自己還沒送出時多知道什麼**：摘要與說明列只有整個任務的個數，清單本來就說得出哪幾筆有人送出了；快速審核跳過那一筆，只說「還有要先送出自己的」，不說是哪一筆、單位有幾個、審到哪裡
- 說明列的順序是清單的順序，看不出測試集。`BT/support/leak_calls.py` 登記三個端點
