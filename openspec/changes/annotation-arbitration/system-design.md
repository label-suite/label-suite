# System Design

change `annotation-arbitration`（issue #1350）的系統設計。需求見 `system-analysis.md`，端點見 `api-contract.md`。2026-12-30 以合併了 #1229 與 #1479 的程式（`03d67d200`）逐項對過。

`T` 是 `backend/app/modules/task/`。

**範圍**（2026-12-29，`clarification.md` Q2）：本單只做仲裁（甲）。標「乙」的是最終例外池，**留在這裡給 [#1517](https://github.com/label-suite/label-suite/issues/1517) 帶走**，本單不做；`specs/`、`design.md`、`tasks.md` 只寫甲。

## 決定

| #         | 決定                                                                                                                                    | 理由                                                                                          | 沒選的                                                               |
| :-------- | :-------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------- | :------------------------------------------------------------------- |
| D1        | **誰能裁、裁過沒有、誰裁的，只有 `repository/arbitration_rules.py` 說**，是 SQL 條件。單位的分支也讀它的結果，不再用 Python 判斷一次    | 工作區、清單、快速審核、儀表板與 #1259 要永遠一致。現在寫在兩處，標記員那一條要各加一次       | 兩處各改；再抽一個 Python 函式，和 SQL 並存                          |
| D2        | **可處理仍只在 `reviewer_share.py`**，加第二順位；待審與爭議中各問一次                                                                  | 端點與畫面不必改（#1229、#1479 已接好）。一句 `OR` 會讓資料庫走完整次執行                     | 一句用順位排序                                                       |
| D3        | **爭議項由伺服器推導並交給畫面**；畫面不自己推導                                                                                        | 只有一份就不會不同。畫面只算兩件要即時的事：合不合得起來、哪些關係會一起不列入                | 兩邊各推導一次                                                       |
| D4        | **最後的答案由純函式 `final_answer.py` 算**，畫面有同一份 `final-answer.ts`，兩邊跑同一份案例 `tests/contracts/final_answer_cases.json` | 按下之前寫的那一句，要和平台存的相同                                                          | 每選一次問平台                                                       |
| D5        | **定稿那一刻算一次並存下來**（`annotation_final_answer`），只給有仲裁或例外的單位；其他單位的最後答案就是最後一次審核的那一份           | Q127 要求只算一次；匯出（#1260）與回饋（#1339）不必重算二十萬筆。只存走過爭議的，其他不重複存 | 每次讀都從票重算；每個單位都存                                       |
| D6        | **票與收尾存選擇，不存值**。值由不可變的作答、那一次審核與鍵算得出來                                                                    | 答案少存一份，也不會和來源不同                                                                | 字典原本的 `finalized_value`、`has_finalized_value`、`source_digest` |
| D7        | **重送用內容比對**，和 #1229 相同，不用批次識別碼                                                                                       | 同一個人、同一次審核、同樣的選擇與理由，就是同一次。不必信任瀏覽器給的識別碼                  | 字典原本的批次 ID 與摘要                                             |
| D8        | **單位多兩欄**：什麼時候裁定、誰裁定。一個單位的票是一次、一個人送出的，所以寫在單位上                                                  | 「還沒裁定」「他裁定過的」是每一句清單與計數的條件，不該每一列去查票                          | 用 `EXISTS` 查票                                                     |
| D9        | **一項的唯一鍵用鍵的雜湊**，另存原本的鍵                                                                                                | 沒有位置的關係、長的標籤路徑會讓鍵很長，超過 PostgreSQL 索引一列的上限                        | 直接對 `text` 建唯一索引                                             |
| D10       | **寫票只有一個 `RulingWriter`**，拿著鎖才能呼叫；誰能用由呼叫的人先判斷                                                                 | #1259 的負責人裁定是同一種票，不另寫一份                                                      | 兩個 service 各寫一次                                                |
| D11（乙） | **例外項的識別碼就是那張票的 `id`**                                                                                                     | 網址與清單不放爭議項的內容                                                                    | 把鍵放進網址                                                         |
| D12（乙） | **處置帶著畫面讀到的次數**，伺服器用同一個純函式算「那時」與「現在」                                                                    | 分得出兩種沒存入：那一項或那個類型變了，或只是用到的實體變了（Q128）                          | 畫面把實體清單送回來比對                                             |

## 分層與類別

```mermaid
classDiagram
  class ArbitrationService {
    +submit(grant, run_type, unit_id, request)
  }
  class ExceptionItemService {
    +frame(grant, run_type)
    +page(grant, run_type, limit, offset)
    +item(grant, run_type, exception_id)
  }
  class ExceptionResolutionService {
    +resolve(grant, run_type, exception_id, request)
  }
  class RulingWriter {
    +write(locked, unit, ruling)
  }
  class UnitRulingReader {
    +read(unit)
  }
  class RulingRepository {
    +votes(assignment_id)
    +resolutions(assignment_id)
    +add_votes()
    +add_resolutions()
    +settle(final_answer)
    +open_exceptions(run_id)
  }
  class AnnotationArbitrationVote {
    id
    item_no
    output_key
    item_key
    choice
    reason
  }
  class AnnotationExceptionResolution {
    id
    vote_id
    batch_no
    action
    reason
    custom_answer
  }
  class AnnotationFinalAnswer {
    assignment_id
    payload
  }
  ArbitrationService --> ClosingActionRunner
  ArbitrationService --> RulingWriter
  ArbitrationService --> UnitRulingReader
  ExceptionResolutionService --> ClosingActionRunner
  ExceptionResolutionService --> UnitRulingReader
  ExceptionItemService --> UnitRulingReader
  RulingWriter --> RulingRepository
  UnitRulingReader --> RulingRepository
  RulingRepository --> AnnotationArbitrationVote
  RulingRepository --> AnnotationExceptionResolution
  RulingRepository --> AnnotationFinalAnswer
```

| 檔案                                                            | 做什麼                                                                                                                                                                                                                                                                                                                                                              |
| :-------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `T/dispute_items.py`                                            | 純函式。標記員的答案與最後一次審核 → 有順序的爭議項。用 `answer_diff.compare`；「無法裁決」是整個類型一項。個數必等於那一次存的 `dispute_count`                                                                                                                                                                                                                     |
| `T/final_answer.py`                                             | 純函式。合不合得起來、最後的答案、一起不列入的關係、每一項的依據                                                                                                                                                                                                                                                                                                    |
| `T/repository/arbitration_rules.py`                             | D1 的條件                                                                                                                                                                                                                                                                                                                                                           |
| `T/repository/rulings.py`                                       | 票、收尾、最後答案的唯一讀寫處；靜態檢查只准仲裁、例外、定稿卡與歷程讀，和 #1229 的 `test_review_readers.py` 同一種                                                                                                                                                                                                                                                 |
| `T/service/unit_rulings.py`                                     | 一個單位現在的樣子：爭議項、每一項的結果、還有幾項待處置                                                                                                                                                                                                                                                                                                            |
| `T/service/ruling_writer.py`                                    | 拿著鎖寫票、定稿、歷程                                                                                                                                                                                                                                                                                                                                              |
| `T/service/arbitration.py`                                      | 送出仲裁                                                                                                                                                                                                                                                                                                                                                            |
| `T/service/exception_items.py`、`exception_resolution.py`（乙） | 例外處置的讀與寫                                                                                                                                                                                                                                                                                                                                                    |
| `T/router/arbitration.py`、`exception_items.py`（乙）           | 端點                                                                                                                                                                                                                                                                                                                                                                |
| 修改                                                            | `review_branch.py`、`repository/reviewer_share.py`、`repository/review_viewers.py`、`service/review_viewer.py`、`service/sent_review.py`、`conflict_chain.py`、`service/review_facts.py`（`RecordedStandings`）、`service/review_progress.py`、`service/workload.py`、`service/review_submission.py`、`repository/review_revisions.py`、`service/history_writer.py` |

## 誰能裁、什麼算可處理

`arbitration_rules.py` 的四個條件，都是對 `AnnotationReviewUnit` 的一列：

| 條件                       | 意思                                                         | 誰用                                                      |
| :------------------------- | :----------------------------------------------------------- | :-------------------------------------------------------- |
| `not_a_party(viewer)`      | 在名冊上、是仲裁者、不是自己的帳號審的、也不是自己的帳號標的 | 下面兩個；送出時的資格                                    |
| `can_read_dispute(viewer)` | 爭議中而且 `not_a_party`                                     | 「我的單位」第三種；看得到兩邊與理由；歷程的 `arbitrates` |
| `can_rule(viewer)`         | 上一個，而且還沒有人裁定                                     | 「仲裁」按鈕、可處理的第二順位                            |
| `ruled_by(viewer)`         | 他的任何一個成員資格裁定過                                   | 「我的單位」第四種；歷程的 `arbitrated`（還要已定稿）     |

- `ReviewViewer` 多 `annotator_membership_ids`：他的帳號在這個任務的每一個標記員成員資格，含已移除的。標記的人用既有的 `AUTHOR`，不用現在拿著名額的人
- `ReviewViewerReader.branches` 用一句查出這幾個單位的條件，交給 `review_branch`；它不再自己判斷名冊與審過沒有
- 分支多兩個值。`ruled`：爭議中、已經裁定，而他 `can_read_dispute` 或 `ruled_by`，和 `arbitration` 同在第一順位。`annotated`：第六順位裡，爭議中、是啟用中的仲裁者、標記過它
- 清單只在 `arbitration` 寫「仲裁」，所以裁定過的自然寫「編輯」（S239）；`frontend` 的清單不改判斷
- `_parts` 的第四段：`ruled_by` 而且不在前三段。兩段不能重疊，`UNION ALL` 才不會多一列

可處理：

```text
待審而且歸他（現有的 _waiting）  → 有就取清單順序第一個
沒有才問：can_rule 而且沒被排除  → 取清單順序第一個
兩段都扣掉自己還沒送出標記的（_owed）
個數是兩段相加；「還有被擋住的」兩段都算
```

定稿卡的剩餘量、送出之後的下一個、清單的快速審核（`getNextReviewUnit`）與儀表板（#736）都經 `service/review_actionable.py` 的 `ReviewActionableReader`，它只呼叫 `remaining` 與 `next_actionable`，不必各自改。

平台帳號不能用的仲裁者自己登入不了，所以只影響「有沒有人能裁」。那個判斷屬於 #1259：`ready_roster` 裡的仲裁者，扣掉標記過或審過這個單位的帳號，一個都不剩就開放。它放在同一個檔案，用同一份「當事人」。

## 最後的答案

`final_answer(annotator, review, outcomes, rules)`。`outcomes` 是每一項的結果：採 A、採 B、排除，或整個類型的自訂答案。

1. 每一種輸出類型從標記員的答案開始，依 `item_no` 套用：採 A 不變；採 B 拿掉 `before`、放進 `after`；排除兩邊都拿掉。整個類型一項時直接換成那一邊；B 是「無法裁決」就是「無法判定」
2. 自訂答案直接換掉整份
3. 有 `follows` 的類型（關係）最後處理。實體是「無法判定」→ 關係也是，理由相同；否則逐筆看它**用到的那一端**（見下）的位置還在不在，不在就拿掉並記下來
4. 輸出：每種類型的答案、一起不列入的關係、連帶「無法判定」的類型、每一種的依據

**用到哪一端只由平台決定**（`dispute_items.py`）：關係的主體或客體有位置，而且關係所屬那一側**存下來的實體答案**在同一個位置有實體。位置是（段落或發言、起點、終點）。沒有爭議的關係看標記員那一側；審核員那一側看他送出的那一份，**選「無法裁決」之前改過的實體也算**，因為那筆關係就是照它拉的。結果以 `relationUses` 送給畫面，**一筆關係一項**，整個類型一項裡有很多筆關係時也是；畫面不自己推，因為審核員對實體選「無法裁決」時，它看不到他那一側的實體。

**還沒定案的不算不在**：選了兩者皆非的實體，兩邊的位置都算還在；實體整個類型選兩者皆非時，不列出任何關係。平台與畫面的預覽同一條，定稿時沒有這種情形。

只看登錄的形狀與 `OutputRules.follows`，不看類型的名稱（Hard Rule 5）；以一種虛構的輸出類型驗。

**合不合得起來** `misfits(...)`：同一種類型裡已定案與這次選的放在一起，查範圍重疊（`may_overlap` 為否）與標籤數（`OutputRules.most_entries`），回傳互相衝突的是哪幾項。重疊的判斷從 `answer_check._overlaps` 抽出來共用，它現在只說後面那一個。

這些都要離開事件迴圈做（`asyncio.to_thread`），和 #1229 相同。

## 送出仲裁

### 一、只讀

依序，前一個不過就停。全部在拿任何鎖之前：

| 順序 | 查什麼                                   | 不過                                        |
| :--- | :--------------------------------------- | :------------------------------------------ |
| 1    | 任務、角色、階段；名額                   | `404`                                       |
| 2    | 自己還沒送出同一筆的標記                 | `REVIEW_OWN_ITEM_PENDING`，先於單位的任何事 |
| 3    | 單位在不在；他現在的條件                 | `404`                                       |
| 4    | 他的票和這次相同                         | `200`，不寫，照現在的狀態回                 |
| 5    | `not_a_party`                            | `ARBITRATION_NOT_ALLOWED`                   |
| 6    | 已經有人裁定                             | `ARBITRATION_ALREADY_RULED`                 |
| 7    | 他看的不是最後一次審核，含單位因此已定稿 | `ARBITRATION_REVIEW_CHANGED`                |
| 8    | 送來的項目恰好是推導出來的那幾項         | `422`                                       |
| 9    | 每一項都選了；合得起來                   | `ARBITRATION_INVALID`，一次列出全部         |

### 二、寫入的交易

`ClosingActionRunner.run`，角色 `reviewer`：

1. 鎖任務；仍是審核員
2. **在問執行還在不在進行之前**，以 `replay` 這個接點用同一組函式問只讀的第 2 到 7 項：內容相同就回原來的結果，已經有人裁定、審核改過各丟自己的碼。別人剛裁定的或改判的如果是最後一件事，回合已經結束，之後才問就只剩 `ARBITRATION_CONFLICT`。裁定與審核都要先鎖任務才寫得進去，所以這時讀到的不會再變。`run` 的說明本來就准它丟這個動作自己的衝突，`ClosingActionRunner` 不改
3. 執行仍在進行，否則 `ARBITRATION_CONFLICT`
4. `touch_membership`：鎖自己的成員資格
5. `lock_for_review`：名額，再單位
6. **再問一次**第 2 到 7 項：停用、重派與存草稿不經過同一條路。從這裡起不鎖執行、任務或成員資格，也不呼叫 `ReviewAssignment`（#1319 的表）
7. `RulingWriter.write`：
   - 票，一次新增全部，指向那一次審核
   - 單位的 `ruled_at`、`ruled_by_membership_id`；沒有兩者皆非時同一句寫 `settled_at`。條件是還沒裁定、還沒定稿、審核次數相同；不是恰好一列就是程式的錯
   - 定稿時算最後的答案並新增一列
   - 歷程
8. 試標沒有剩下的，回合在同一個交易結束；提交
9. 之後才找下一個可處理的，不在鎖裡；沒有了就呼叫 `after_all_reviewed`

### 三、歷程

- 每一項一筆 `adjudicated`，來源指向它的票；起算時間與耗時只在第一筆
- **順序**：先是採用的，依項目的順序；**兩者皆非最後**。同一次送出的時間相同，最後寫的就是最後一件事，和 #1229 `d89df052e` 的道理相同
- 快照：每一種輸出類型只有這一次裡**最後一筆改變答案的**才帶，內容是這一次之後的完整作答。採標記員與兩者皆非不改變答案，不帶；從票看得出是哪一項、選了哪一邊
- 定稿時一起不列入的關係不另立事件；讀的人從最後的答案取（§操作紀錄裡的每一筆事件 第 10 條）

### 四、同時發生

| 同時                                                             | 為什麼只有一個成立                                                                                                                                                                              |
| :--------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 兩位仲裁者                                                       | 都要鎖任務；後到的在第 2 步看到 `ruled_at` → `ARBITRATION_ALREADY_RULED`，前一個讓回合結束也一樣                                                                                                |
| 仲裁與改判，仲裁先                                               | 改判在 `replay` 與 `_check_open` 都看到已裁定 → `REVIEW_UNIT_NOT_REVIEWABLE`，畫面重讀、換成裁定的結果。`replay` 也要問，否則仲裁讓回合結束時，他得到的是衝突，畫面會說成「已經在其他分頁送出」 |
| 仲裁與改判，改判先                                               | 第 2 步看到審核次數變了 → `ARBITRATION_REVIEW_CHANGED`，改判讓單位定稿、回合結束也一樣                                                                                                          |
| 最後兩個單位                                                     | 任務的鎖；回合恰好結束一次                                                                                                                                                                      |
| 資料庫放棄了其中一個寫入，或回合因為別的單位、退回草稿而不再進行 | `ARBITRATION_CONFLICT`，畫面重讀，沒有變就自動再送一次                                                                                                                                          |

## 處置例外（乙）

專案負責人的四個端點用和標記完成相同的授權：`TASK_DETAIL_VIEW` 加「只限專案負責人」，再加資源的條件。「處置最終例外」這個待啟用的鍵不拿來判斷（06-02-S39）。

讀一項時給：題目、兩邊與審核員的理由、裁定的人與理由、同一個單位其他項的結果、可用來拉關係的實體、`resolutionRevision`（這個單位收尾過幾次）。專案負責人自己還沒送出同一筆的標記時，清單照列、照數，開不了。

確認處置，只讀的檢查依序是：任務與角色 → 那一項存在 → 自己還沒送出 → 和最近一次相同就是重送 → **那一項已經收尾，或自訂答案時那個類型在他讀到之後有變** → 自訂答案的條件（正式標記、沒有排除過、答案合法）→ 採 A 或 B 時合得起來 → **用到的實體變了**。

最後一個用同一個純函式算兩次：只套用他讀到的那幾次收尾，與全部套用。比「會一起不列入的關係」與「給他選的實體」，不同就是 `EXCEPTION_ENTITIES_CHANGED`。別的輸出類型有變動但不影響這兩樣時照常寫入。

寫入走同一條路，角色 `project_leader`：任務 → 成員資格 → 名額 → 單位 → 再問一次 → 收尾 → 沒有待處置的就定稿、存最後的答案 → 歷程。

- 一次確認是一個 `batch_no`，單位內從 1 遞增。自訂答案一次寫那個類型的每一項，含已經定案的；答案只放在他打開的那一項那一列
- 一項目前的結果：`batch_no` 最大的收尾，沒有就是票
- 歷程：排除寫 `excluded`，其他寫 `exception_resolved`，每一項一筆；快照規則同上
- 已定稿的單位不能再處置

## 數字

都從同一個來源，不另寫查詢（`REVIEW_PROGRESS`、`TASK_WORKLOAD`）：

| 數字                        | 怎麼算                                                       | 驗               |
| :-------------------------- | :----------------------------------------------------------- | :--------------- |
| 爭議池「N 項待仲裁」        | 爭議中而且還沒裁定的單位，加總最後一次審核的 `dispute_count` | 03-03-S188       |
| 最終例外池「M 項待處置」    | 選了兩者皆非而沒有收尾的票                                   | S188、S202、S205 |
| 完成檢查的 `disputed`       | 爭議中的單位，**含只等例外池的**，規則不變                   | S199、S202、S205 |
| 完成檢查的 `exceptions`     | 同例外池那一格，只算這一次執行                               | S202、S205       |
| 標記進度的爭議項數（#1258） | 同爭議池那一格                                               | S253             |

被排除的名額都不算：數整次執行的那幾句和 `state_counts` 一樣用 `beside_exclusions`，逐個問的用 `not_excluded`，不另寫排除的條件。`state_counts` 一次收好幾次執行，沒有的執行也在結果裡；`require_every_unit` 仍先檢查有沒有缺單位。只等例外池的單位同時讓兩個條件不滿足，這是 #1147 原本就寫好的意思：一個說還沒定稿，一個說還有幾項。

## 花多少

二十萬筆的規則照 #1229：已知執行時不另外比對任務；條件寫出完整的鍵，索引用不上的比對經函式；不經合併去查別的表。#1479 量出來的四條也照做：**逐個單位問的，只看索引上的一列**；**數整次執行的，用完整外部合併把兩邊各走一次**；**不用 `NOT EXISTS`**，表很小或統計不認得這次執行時，PostgreSQL 會為每一個單位把它讀一遍；數整次執行時准許把別的任務的列走過一遍（#1479 `clarification.md` Q8）。剛建好、還沒有統計資料的 PostgreSQL 與留用的計畫都要量。

| 動作                               | 跟什麼一起變大         | 上限                          |
| :--------------------------------- | :--------------------- | :---------------------------- |
| 送出仲裁、確認處置，正式標記       | 這個單位有幾項         | 2 秒                          |
| 同上，試標                         | 再加回合的完成檢查     | PostgreSQL 5 秒、SQLite 10 秒 |
| 可處理的第二順位、第三與第四種單位 | 這次執行裡爭議中的單位 | 2 秒                          |
| 爭議池與例外池的數字               | 同上；待處置的票       | 2 秒                          |
| 例外清單的一頁                     | 待處置的票             | 2 秒                          |

量測接在 `scripts/measure-annotation-reads.mjs`，加三個案例：二十萬個單位裡兩萬個爭議中、兩千項待處置、一個單位五百個爭議項。**只在 GitHub 的主機上量**。

**已知限制沿用** #1479 Q7：600,000 個名額的試標、PostgreSQL 還沒有這次執行的統計時，數名額可能超過上限；試標送出的完成檢查也數它。沒有統計的時間照量、印出來，不當成失敗；有統計的照上限。

試標送出時拿著任務的鎖最久約 1.2 秒（#1229 量的），仲裁與收尾排在同一個鎖後面。一個人一次只送一個單位，先接受；量到超過上限就停下回報。

**量到的**（2026-12-30，GitHub 的主機，後端 2 CPU 與 1 GB；每一格是三次執行裡最久的秒數，全部在上限內；每次執行裡每一個動作連做三遍，只有「500 項」的送出仲裁做一遍，因為每一種狀態各裁定一個還沒裁定過的大單位）。二十萬個單位、兩萬個爭議中、兩千項兩者皆非、兩個 500 項的單位，讀的人是仲裁者兼專案負責人，自己沒有待審的：

| 動作                         | 上限                    | SQLite | PostgreSQL | 留用的計畫 | 沒有統計 |
| :--------------------------- | :---------------------- | :----- | :--------- | :--------- | :------- |
| 送出仲裁，正式標記           | 2                       | 0.67   | 0.80       | 0.83       | 0.49     |
| 同上，500 項                 | 2                       | 0.70   | 0.95       | 0.94       | 0.62     |
| 送出仲裁，試標               | PostgreSQL 5、SQLite 10 | 2.26   | 1.15       | 1.20       | 1.93     |
| 同上，500 項                 | 同上                    | 2.63   | 1.31       | 1.31       | 2.02     |
| 讀爭議中的單位，500 項也一樣 | 2                       | 0.04   | 0.04       | 0.04       | 0.05     |
| 讀已裁定而定稿的單位，500 項 | 2                       | 0.39   | 0.43       | 0.39       | 0.40     |
| 下一個可處理的               | 2                       | 0.59   | 0.94       | 0.87       | 0.64     |
| 清單的第一頁與最後一頁       | 2                       | 0.64   | 0.54       | 1.05       | 0.81     |
| 爭議池與例外池的數字         | 2                       | 0.25   | 0.14       | 0.18       | 0.35     |
| 拿著任務的鎖，正式標記       | 只記下                  | 0.05   | 0.06       | 0.05       | 0.06     |
| 拿著任務的鎖，試標           | 只記下                  | 1.70   | 0.32       | 0.34       | 1.41     |

沒有統計時也照同一個上限判斷；只有試標裡數名額的三項（兩種送出仲裁與任務概覽）照 #1479 Q7 只記下。正式標記的任務概覽也以 2 秒判斷，最久 1.71 秒（SQLite）。

另外三種時候也在上限內：剛發布、沒有人送出過的，最久 0.53 秒（任務概覽）；全部定稿、其中兩萬個由仲裁定稿的，清單一頁最久 1.65 秒；別的任務另有二十萬個仲裁定稿的單位時，任務概覽以外最久 1.00 秒。待仲裁的個數（`items_to_rule_on`）讀過整次執行的單位，仍在上限內，所以不另加索引。

查的列數由 `test_arbitration_volume.py` 守：60 個與 200,000 個單位、爭議相同時，讀單位、送出仲裁與下一個可處理的看的列一樣多。

索引：票要有 `(run_id, choice)`，否則數例外要走完全部的票；單位加一個部分索引 `(run_id, ruled_by_membership_id)`，條件是 `ruled_by_membership_id IS NOT NULL`，否則每一位審核員的清單都要走完整次執行才知道他裁定過哪幾個（`clarification.md` Q6）。其他的照量到的數字再決定。

## 誰看得到什麼

| 誰                                 | 收到什麼                                                                      |
| :--------------------------------- | :---------------------------------------------------------------------------- |
| 可以裁的人                         | 每一項的兩邊、審核員的決策與理由                                              |
| 裁定過的人、有資格的人，等例外池時 | 每一項的結果；沒有別人寫的裁定理由                                            |
| 原審核員                           | 自己的審核、已有票的說明、每一項的結果                                        |
| 別的審核員                         | 每一項的結果；只有審核員那一側有、又沒有被採用的，不說是什麼（沿用 #1229 A3） |
| 專案負責人（乙）                   | 只有例外項：兩邊、審核員與裁定者的理由與姓名                                  |
| 標記員                             | 沒有新欄位。仲裁與處置的有無、時間都看不出來，任務卡不換位置                  |
| 自己還沒送出同一筆的人             | `409`，什麼都沒有                                                             |

- 兩個理由都存在票與收尾，也寫進歷程；試標回合結束之後由 #1339 給標記員自己那一筆的，所以畫面先說（S428、S429）
- 都不讀標準答案與切分（Hard Rule 6）；例外處置的題目用和審核員相同的遮蔽（S313）
- log 只有識別碼與結果；錯誤只有第幾項與代碼，不含鍵：鍵裡有答案的文字

`RecordedStandings` 接上 `arbitrates`、`arbitrated` 與 `rules`，之後以真的資料重跑 #774 整組可見範圍測試。

## 關鍵情境

### Scenario: 採審核員的無法裁決定案為無法判定

```mermaid
sequenceDiagram
  participant Client
  participant R as arbitration router
  participant S as ArbitrationService
  participant F as final_answer
  participant C as ClosingActionRunner
  participant W as RulingWriter
  participant DB
  Client->>R: PUT 送出仲裁：每一項的選擇、理由、審核的記號
  R->>S: submit
  S->>DB: 只讀：欠標記、資格、裁過沒有、審核是不是同一次
  S->>F: 推導項目；合不合得起來
  alt 沒選完或合不起來
    S-->>R: 400 ARBITRATION_INVALID，沒有拿任何鎖
  end
  S->>C: run(write, replay)
  C->>DB: 鎖任務；仍是審核員；不是重送
  C->>DB: 鎖成員資格、名額、單位；再問一次
  C->>W: write
  W->>DB: 票、裁定與定稿時間
  W->>F: 最後的答案
  W->>DB: 最後的答案、歷程
  opt 試標而且沒有剩下的
    C->>DB: 回合結束
  end
  C->>DB: 提交
  S->>DB: 下一個可處理的
  R-->>Client: 200，finalized
```

### Scenario: 別人先裁定就換成現在的樣子

```mermaid
sequenceDiagram
  participant A as 仲裁者甲
  participant B as 仲裁者乙
  participant S as ArbitrationService
  participant DB
  A->>S: 送出
  B->>S: 送出
  S->>DB: 甲拿到任務的鎖，寫票，提交
  S->>DB: 乙拿到鎖，再問一次：已經裁定
  S-->>B: 409 ARBITRATION_ALREADY_RULED，什麼都沒寫
  B->>S: 重讀單位：定稿卡，或只能看的仲裁版面
```

### Scenario: 用到的實體在別的視窗變動

（乙，Q128）

```mermaid
sequenceDiagram
  participant Client as 視窗二
  participant S as ExceptionResolutionService
  participant F as final_answer
  participant DB
  Client->>S: 確認處置，讀到第 1 次收尾
  S->>DB: 現在是第 2 次
  S->>F: 只套用第 1 次；全部套用
  S-->>Client: 409 EXCEPTION_ENTITIES_CHANGED
  Client->>S: 重讀這一項；選的與寫的都留著
```

## 測試

| 守什麼           | 怎麼驗                                                                                                                                    |
| :--------------- | :---------------------------------------------------------------------------------------------------------------------------------------- |
| 兩邊算的相同     | `final_answer_cases.json`，後端與前端都跑；涵蓋每一種形狀、段落與發言、無法判定、排除、全部不見                                           |
| 只有一處說誰能裁 | 每一種人與單位的組合，分支、清單、個數、下一個與送出的結果一致                                                                            |
| 恰好一次         | #1147 的 `assert_two_last_actions_complete_once`、`assert_last_action_replays`、`assert_review_counts_hold`，仲裁與收尾各一次，兩種資料庫 |
| 沒有值也算解決   | 只剩排除的單位讓試標回合結束、正式標記能結案                                                                                              |
| 看不出來         | 逐欄列出回應；標記員每一個回應在裁定前後逐字相同；log 與錯誤裡找不到埋進去的字                                                            |
| 真的走一遍       | 端對端：試標、審核、仲裁、例外、等待 IAA、正式標記。`finishRound` 的檔案改用真的動作                                                      |

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`

由 `tasks.md` 1.2、1.3 先寫進去並標為規劃，實作時校正。

| 節                         | 異動 | 摘要                                                             |
| :------------------------- | :--- | :--------------------------------------------------------------- |
| §04-02 送出審核與定稿 之後 | 新增 | 仲裁與最終例外：誰能裁只有一處、上鎖的順序、最後的答案什麼時候算 |
| §標記歷程                  | 修改 | 一次送出多筆時的順序與快照；仲裁與例外的可見範圍                 |
| §已知限制，上鎖的表        | 修改 | 加仲裁與收尾兩列                                                 |
| 資料表清單                 | 新增 | `annotation_final_answer`                                        |

## 資料模型異動

- `docs/diagrams/architecture/data-table-dictionary.mdx`、`docs/diagrams/architecture/database-schema.er.json`：由 `tasks.md` 1.2 先改；`pnpm check:er` 要通過

| 表                                      | 異動                                                                                                                                                                                                                                                                                                                                       |
| :-------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `annotation_arbitration_vote`           | 新建，比字典原本的規劃少：`id`、`task_id`、`run_id`、`assignment_id`、`review_revision_id`、`item_no`、`output_key`、`item_key`、`item_digest`、`choice`、`reason`、`ruled_by_membership_id`、`ruled_at`。唯一 `(assignment_id, output_key, item_digest)`、`(assignment_id, item_no)`；索引 `(run_id, choice)`。只新增，觸發器擋更新與刪除 |
| `annotation_exception_resolution`（乙） | 新建：`id`、`task_id`、`run_id`、`assignment_id`、`vote_id`、`batch_no`、`action`、`reason`、`custom_answer`、`resolved_by_membership_id`、`resolved_at`。唯一 `(assignment_id, batch_no, vote_id)`。`custom_answer` 只在自訂答案有值。只新增，觸發器同上                                                                                  |
| `annotation_final_answer`               | 新建：`assignment_id`（PK，指向單位）、`payload`、`settled_at`。只新增                                                                                                                                                                                                                                                                     |
| `annotation_review_unit`                | 加 `ruled_at`、`ruled_by_membership_id`（複合 FK 到成員資格）；CHECK 兩個同時有值，而且有值時審核過；部分索引 `(run_id, ruled_by_membership_id)`，條件是 `ruled_by_membership_id IS NOT NULL`                                                                                                                                              |
| `annotation_history_event`              | CHECK `snapshot_for_answer_changes` 拿掉 `adjudicated`；`record_history` 改成檢查同一次裡每一種改變過的輸出類型恰有一份                                                                                                                                                                                                                    |

- 外鍵指向單位，不指向名額（#1327）
- 一個 migration 接在 #1229 的 `9c1e5b7a3d42` 之後，不補舊資料：沒有任何裁定過的單位
- **升版**：PostgreSQL 直接加；SQLite 的歷程表重建，觸發器一起重建，做法照 `b4e8d1c60a27`；`annotation_review_unit` 被草稿與修訂以 RESTRICT 指著，不能重建，所以加兩欄之後改存著的定義文字，做法照 `b7e2c94d1a60`（`clarification.md` Q3）。PostgreSQL 的歷程 CHECK 最後才改，獨佔鎖只留到那一次掃描結束
- **降版**：有任何票或收尾時拒絕，和 #1229 相同；空的才還原得了
- **有票就凍結審核，由資料庫守**：`annotation_review_submission_revision` 加一個 `BEFORE INSERT` 觸發器，那個單位的 `ruled_at` 有值就拒絕。前一版的程式不認得票，退回去時仍會讓原審核員改判；它一定先新增修訂、再改單位，在同一個交易，所以擋住修訂就什麼都不會變。這一版的程式先自己拒絕，碰不到它。草稿不另外擋：只有待審的單位存得進草稿，有票的單位一定審核過
- 字典「`item_key` 的編碼待定」就此定案：`answer_diff` 給的那一個字串

## 給使用者的介面說明

本次無共用元件異動（`app/core/` 不改）。

## 權限檢查點

| 動作                       | 角色       | PRD 的格                                              | 另外的條件                            |
| :------------------------- | :--------- | :---------------------------------------------------- | :------------------------------------ |
| 送出仲裁                   | 審核員     | 「04 標記清單與標記工作區（審核與仲裁）」審核員 `R/E` | `not_a_party`、還沒裁定、自己不欠標記 |
| 看裁定的結果               | 審核員     | 同上 `R`                                              | 開得了這個單位                        |
| 例外清單、一項、處置（乙） | 專案負責人 | 同一列 `R/E`，`E` 只用在例外池                        | 那一項待處置、自己不欠標記            |

同時是兩種角色的人只看路徑上的作用角色。

## 和 #1259 共用什麼

| 規則                         | 放哪裡                                               | #1259 另外做                                                 |
| :--------------------------- | :--------------------------------------------------- | :----------------------------------------------------------- |
| 爭議項、兩邊、理由給誰看     | `dispute_items.py`、`UnitRulingReader`               | 讀取的端點                                                   |
| 選完才送、合不合得起來、關係 | `final_answer.py`；畫面的 `final-answer.ts` 與裁定列 | —                                                            |
| 寫票、定稿、歷程、重送       | `RulingWriter`                                       | 自己的 service：角色是專案負責人                             |
| 當事人是誰                   | `arbitration_rules.py`                               | 「沒有人能裁」的條件與開放的時機                             |
| 定案來源的兩種說法           | 誰裁的從成員資格看得出來                             | 票加一欄，**裁定當下**寫下是哪一種：名冊之後會變，不能事後推 |
| 例外清單                     | `RulingRepository.open_exceptions`                   | 03-03 的表格                                                 |

## 待決

沒有。兩題由主 session 2026-12-29 裁定（`clarification.md` Q1、Q2）：快照一次送出、每一種輸出類型只存一份；切成兩張，本單是甲。

## 甲、乙各留什麼

| 東西                                 | 甲（本單）                                         | 乙（#1517）                                         |
| :----------------------------------- | :------------------------------------------------- | :-------------------------------------------------- |
| 表                                   | 票、最後的答案、單位兩欄、歷程的 CHECK             | `annotation_exception_resolution`，另一個 migration |
| `final_answer.py`、`final-answer.ts` | 採 A、採 B、合不合得起來、關係跟著實體             | 加排除與自訂答案兩種結果                            |
| 待處置的項數                         | 選了兩者皆非的票數。甲的裁定一成立就會有，不能寫 0 | 扣掉已經收尾的                                      |
| `ruling`、`finalCard`、`route`       | 仲裁的值                                           | 例外的值                                            |
| 歷程的可見範圍                       | `arbitrates`、`arbitrated`                         | `rules`                                             |
