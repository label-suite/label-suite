# System Design

change `final-exceptions`（issue #1517）的系統設計。需求見 `system-analysis.md`，端點見 `api-contract.md`。以 #1350 的分支 `a80e0649a` 對過；沒有寫到的照 `annotation-arbitration/system-design.md`（下稱「#1350 sd」）。

`T` 是 `backend/app/modules/task/`。

## 決定

| #   | 決定                                                                                                       | 理由                                                                                     | 沒選的                                              |
| :-- | :--------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------- | :-------------------------------------------------- |
| E1  | **例外項的識別碼是那張票的 `id`**                                                                          | 網址、清單與請求都不放爭議項的內容；一個例外項恰好一張票                                 | 把輸出類型與鍵放進網址                              |
| E2  | **`final_answer.py` 多兩種結果**：排除一項、換掉整個輸出類型。採用與排除是一項的選擇，自訂是一種類型的答案 | 合不合得起來、關係跟著實體、預覽都已經在那裡；兩邊同一份案例                             | 另寫一個函式，把兩份規則合起來                      |
| E3  | **存選擇，不存值**，只有自訂答案存值，而且只存在他打開的那一項那一列                                       | 和票相同（#1350 D6）；一批五百項不存五百份                                               | 字典原本的 `finalized_value`、`has_finalized_value` |
| E4  | **一次確認是一個 `batch_no`**，單位內從 1 遞增；目前的結果是最大的那一個                                   | 「他看到的是第幾次」一個數字就說得清楚，伺服器能重算他那時看到的樣子                     | 每一項各自的 `version_no`；批次 ID 與摘要           |
| E5  | **畫面送回看到的次數，伺服器用同一個純函式算「那時」與「現在」**                                           | 分得出「那一項變了」與「只是用到的實體變了」（Q128），不必信任畫面送來的清單             | 畫面把它看到的關係與實體送回來                      |
| E6  | **重送比內容**，和 #1229、#1350 相同                                                                       | 同一個人、同樣的處置、緊接在他看到的那一次之後，就是同一次                               | 冪等 ID                                             |
| E7  | **每一位啟用中的專案負責人都能處置**，不看他是不是當事人                                                   | 最後一道出口；規格只擋自己還沒送出的（Q5）                                               | 沿用仲裁者的當事人條件                              |
| E8  | **關係的自訂答案，有位置的一端一律算「用到實體」**                                                         | 他只能從已定案的實體拉，所以每一端都來自實體；之後實體不在了，那一筆一起不列入，不必擋下 | 記下他那時選得到哪些實體                            |
| E9  | **待處置的數字用兩份計數相減的合併**，不逐張票問有沒有收尾                                                 | #1479：小表或舊統計時逐列查會變成平方倍                                                  | `NOT EXISTS`；在單位上存個數                        |
| E10 | **快照一次確認、每種輸出類型至多一份**，放在最後一筆改變答案的（Q1）                                       | 自訂答案一批可以有五百筆事件                                                             | 每一筆都存；都不存                                  |

## 分層與類別

```mermaid
classDiagram
  class ExceptionItemService {
    +frame(grant, run_type)
    +page(grant, run_type, limit, offset)
    +item(grant, run_type, exception_id)
  }
  class ExceptionResolutionService {
    +resolve(grant, run_type, exception_id, request)
  }
  class ExceptionRepository {
    +open_exceptions(task_id, run_id)
    +locate(run_id, exception_id)
    +next_open(run_id, unit)
    +record(run, assignment_id, batch)
  }
  class RulingRepository {
    +votes(assignment_id)
    +settle(run, assignment_id, payload)
  }
  class UnitRulingReader {
    +read(row, run_id, assignment_id)
    +worked_out(read)
  }
  class AnnotationExceptionResolution {
    id
    vote_id
    batch_no
    action
    reason
    custom_answer
  }
  ExceptionItemService --> ExceptionRepository
  ExceptionItemService --> UnitRulingReader
  ExceptionResolutionService --> ClosingActionRunner
  ExceptionResolutionService --> ExceptionRepository
  ExceptionResolutionService --> UnitRulingReader
  ExceptionResolutionService --> RulingRepository
  UnitRulingReader --> RulingRepository
  UnitRulingReader --> ExceptionRepository
  ExceptionRepository --> AnnotationExceptionResolution
```

| 檔案                                                                     | 做什麼                                                                          |
| :----------------------------------------------------------------------- | :------------------------------------------------------------------------------ |
| `T/models/exceptions.py`、`T/repository/exceptions.py`                   | 收尾的唯一讀寫處；哪些例外項還開著只在這裡說，清單、位置、下一項與 #1259 都用它 |
| `T/service/exception_items.py`、`exception_resolution.py`                | 讀與寫                                                                          |
| `T/service/exception_viewer.py`                                          | 任務、階段、那一項、他自己欠不欠標記；讀與寫問同一組                            |
| `T/router/exceptions.py`、`T/schemas/exceptions.py`                      | 端點                                                                            |
| 修改 `T/final_answer.py`                                                 | E2                                                                              |
| 修改 `T/service/unit_rulings.py`                                         | `UnitRulings` 多收尾，與每一項目前的結果；可以只算到第幾次                      |
| 修改 `T/service/ruling_data.py`、`sent_review.py`、`T/conflict_chain.py` | 例外的結果、路線、依據、被排除的項、責任鏈                                      |
| 修改 `T/service/history_writer.py`                                       | 快照的檢查（E10）；快照裡被排除的輸出類型可以是空的                             |
| 修改 `T/service/review_facts.py`                                         | `RecordedStandings` 對專案負責人給 `rules`                                      |
| 修改 `T/repository/rulings.py` 的 `RulingCounts`                         | 扣掉收尾過的                                                                    |

`final_answer.py` 現在的簽名收 `ItemChoice`。加 `excluded`，另收 `customs: Mapping[str, Output]`；兩者都沒有時結果和現在逐字相同，所以 #1350 的呼叫者與案例不改。

## 每一項目前的結果

```text
有收尾 → batch_no 最大的那一筆：annotator / reviewer / custom / exclude
沒有   → 票：annotator / reviewer / neither（還開著）
```

套用順序：

1. 每種輸出類型從標記員的答案開始。有自訂答案的整份換掉；其他照 #1350 逐項套用，排除的兩邊都拿掉
2. **整個類型一項而被排除**：那一種沒有答案，不是「無法判定」。實體是這樣時，用到實體的關係全部不列入（S372 (3)）
3. 關係跟著實體，規則同 #1350。自訂的關係照 E8。實體是「無法判定」時關係也是，**已經排除的關係仍記著排除**（S372 (2)）
4. 沒有開著的項就是最後的答案；`payload` 多 `excluded`：哪一種輸出類型、哪一項（整個類型是 `null`）

**給他選的實體**：實體那一種裡沒有爭議的，加上已定案而留下的；還開著的不給。整個類型一項而還開著時一個都沒有。

**合不合得起來**：只在採 A、採 B 時查，已定案的與這一項放在一起，用 `misfits`。

**自訂答案合不合法**：`check_answer`，其他輸出類型填目前的結果，只看這一種的錯誤；拿掉「無法判定要寫理由」那一條，和審核員的修正相同。空的清單不合法。

## 讀

- 清單與外框：一句列出還開著的例外項，順序是資料、名額、`item_no`。每一列要的（標記員、摘要、他欠不欠標記）以完整的鍵去查
- 一項：`UnitRulingReader` 讀票、收尾與兩份答案，離開事件迴圈再算
- 三個人的姓名與短碼用審核員左欄的同一個函式
- 都在一個快照裡讀；不留紀錄

## 確認處置

### 一、只讀

全部在拿任何鎖之前，前一個不過就停：

| 順序 | 查什麼                                                                       | 不過                                          |
| :--- | :--------------------------------------------------------------------------- | :-------------------------------------------- |
| 1    | 任務、專案負責人、階段                                                       | `404`                                         |
| 2    | 那一項屬於這一次執行、沒有被排除                                             | `404`                                         |
| 3    | 自己還沒送出同一筆的標記                                                     | `REVIEW_OWN_ITEM_PENDING`，不說那一項現在怎樣 |
| 4    | 他看到的次數之後那一次，恰好是他自己相同的處置                               | `200`，不寫                                   |
| 5    | 那一項還開著；自訂答案時，那一種輸出類型在他看到之後沒有任何收尾             | `EXCEPTION_ALREADY_RESOLVED`                  |
| 6    | 自訂答案：正式標記、那一種沒有排除過、內容合法。採 A、採 B：合得起來         | `EXCEPTION_INVALID`                           |
| 7    | 只算到他看到的次數，和全部算進去，**這一次會不列入的關係與給他選的實體**相同 | `EXCEPTION_ENTITIES_CHANGED`                  |

第 7 項用同一個函式算兩次。別的輸出類型有變動而不影響這兩樣時，照常寫入。

### 二、寫入的交易

`ClosingActionRunner.run`，角色 `project_leader`：

1. 鎖任務；仍是專案負責人
2. **問執行還在不在進行之前**，以 `replay` 接點再問第 2 到 7 項：先到的那一位可能剛讓回合結束，後到的要得到自己的原因。收尾、裁定與審核都要先鎖任務，這時讀到的不會再變
3. 執行仍在進行，否則 `EXCEPTION_CONFLICT`
4. `touch_membership`（`project_leader`）、`lock_for_review`：名額，再單位
5. 再問一次第 3 項與單位還沒定稿：重派不拿任務的鎖
6. 新增收尾：`batch_no` 是現在最大的加一。自訂答案一次寫那一種的每一項，含已定案的
7. 沒有開著的項：同一句寫 `settled_at`（條件是已裁定、還沒定稿），存最後的答案
8. 歷程；試標沒有剩下的就結束回合；提交
9. 之後才找下一項，不在鎖裡

### 三、歷程

- 排除寫 `excluded`，其他寫 `exception_resolved`；每一個被收尾或取代的項一筆，來源指向它的收尾；起算時間只在第一筆
- 快照：這一次之後那一種輸出類型和之前不同時，放在最後一筆；採標記員答案時和之前相同，不放；`excluded` 一律不放
- 之後別的事件的快照裡，被排除的整個輸出類型是空的。`history_writer._check_shapes` 對例外收尾改成准許空的
- 一起不列入的關係不另立事件，讀的人從最後的答案取

### 四、同時發生

| 同時                             | 為什麼只有一個成立                                                 |
| :------------------------------- | :----------------------------------------------------------------- |
| 兩位專案負責人處置同一項         | 任務的鎖；後到的在第 2 步看到已收尾 → `EXCEPTION_ALREADY_RESOLVED` |
| 處置的是同一個單位的不同項       | 都成立；`batch_no` 在單位的鎖裡取，不會撞號；最後的那一個定稿      |
| 最後兩個單位各剩一項             | 都成立，回合恰好結束一次                                           |
| 後到的那一位，先到的已讓回合結束 | 第 2 步先分出原因                                                  |
| 停用這位專案負責人               | 停用先 → `404`；最後一位啟用中的專案負責人停用不了（既有規則）     |
| 資料庫放棄了其中一個寫入         | `EXCEPTION_CONFLICT`，畫面重讀，沒有變就自動再送一次               |

## 數字

| 數字                     | 怎麼算                                                                               | 驗                     |
| :----------------------- | :----------------------------------------------------------------------------------- | :--------------------- |
| 待處置的項數             | 選了兩者皆非的票，和收尾過的票完整合併，兩邊各走一次，數沒有對到的；再和排除名額合併 | 03-03-S188、S202、S205 |
| 爭議中的單位             | 不變：`settled_at` 有值就不算                                                        | S199                   |
| 標記進度的項數（#1258）  | 同第一列                                                                             | S253                   |
| `RecordedReviews.counts` | 不變：沒有爭議中的單位就不數例外                                                     | S202                   |

被自訂答案取代的採 A、採 B 也有收尾，但它們的票不是兩者皆非，不會多扣。

## 花多少

寫法照 #1350 sd §花多少 與它群組 5 學到的：

- 逐項查的只看索引上的一列；數整次執行的用完整外部合併；不用 `NOT EXISTS`
- 計畫要在四種時候看：剛建好沒有統計、票與收尾只有幾十列、別的任務有很多、留用的計畫；PostgreSQL 先清過索引裡刪掉的列再看，否則小表會整張讀

| 動作                                  | 跟什麼一起變大         | 上限                          |
| :------------------------------------ | :--------------------- | :---------------------------- |
| 確認處置，正式標記；一批 500 項也一樣 | 這個單位有幾項         | 2 秒                          |
| 同上，試標                            | 再加回合的完成檢查     | PostgreSQL 5 秒、SQLite 10 秒 |
| 讀一項，單位有 500 項                 | 這個單位有幾項         | 2 秒                          |
| 清單的第一頁與最後一頁、下一項        | 這次執行裡兩者皆非的票 | 2 秒                          |
| 待處置的數字                          | 同上與收尾             | 2 秒                          |

量測接在 `scripts/measure-annotation-reads.mjs`，加一個案例：二十萬個單位、兩萬個例外項、一半已收尾。**只在 GitHub 的主機上量**，超過就停下回報。沒有統計的大型試標照 #1479 Q7 只印出來。

索引：收尾 `(assignment_id, batch_no, vote_id)` 是唯一鍵；另一個 `(run_id, vote_id)` 給計數。清單要從兩者皆非的票找，`(run_id, choice)` #1350 已有。

## 誰看得到什麼

| 誰                   | 收到什麼                                                                       |
| :------------------- | :----------------------------------------------------------------------------- |
| 專案負責人，這個畫面 | 那個單位的題目、兩邊、審核員與裁定者的理由、三個人的姓名                       |
| 專案負責人，歷程     | 那一筆還有開著的例外項時，照 `annotation-history` 的既有規則；沒有開著的就沒有 |
| 審核員               | 只能看的卡與定稿卡多例外的結果，沒有處置的理由；責任鏈有專案負責人的姓名       |
| 標記員               | 沒有新欄位；試標結束前逐字相同；任務卡不換位置                                 |
| 自己還沒送出同一筆的 | `409`；清單只說開不了                                                          |

都不讀標準答案與切分（Hard Rule 6）。log 只有識別碼與處置的種類；錯誤只有位置與代碼。

## 關鍵情境

### Scenario: 全數收尾後定稿

```mermaid
sequenceDiagram
  participant Client
  participant R as exceptions router
  participant S as ExceptionResolutionService
  participant F as final_answer
  participant C as ClosingActionRunner
  participant DB
  Client->>R: PUT 確認處置：種類、理由、看到第幾次
  R->>S: resolve
  S->>DB: 只讀：那一項、自己欠不欠標記、票與收尾
  S->>F: 合不合得起來；那時與現在
  alt 不能寫
    S-->>R: 409 或 400，沒有拿任何鎖
  end
  S->>C: run(write, replay)
  C->>DB: 鎖任務；仍是專案負責人；再問一次；執行仍在進行
  C->>DB: 鎖成員資格、名額、單位
  S->>DB: 收尾
  S->>F: 最後的答案
  S->>DB: 定稿時間、最後的答案、歷程
  opt 試標而且沒有剩下的
    C->>DB: 回合結束
  end
  C->>DB: 提交
  S->>DB: 下一項
  R-->>Client: 200：還有幾項、下一項
```

### Scenario: 另一個視窗先收尾時整批不寫入

```mermaid
sequenceDiagram
  participant A as 甲視窗
  participant B as 乙視窗
  participant S as ExceptionResolutionService
  participant F as final_answer
  A->>S: 打開關係那一項，看到第 0 次；用「心房」拉一筆
  B->>S: 自訂實體，沒有「心房」→ 第 1 次
  A->>S: 確認處置，看到第 0 次
  S->>F: 算到第 0 次；算到第 1 次
  S-->>A: 409 EXCEPTION_ENTITIES_CHANGED，什麼都沒寫
  A->>S: 重讀；選的與拉的都留著，寫出那一筆會不列入
  A->>S: 再確認，看到第 1 次
  S-->>A: 200
```

## 測試

| 守什麼         | 怎麼驗                                                                                                         |
| :------------- | :------------------------------------------------------------------------------------------------------------- |
| 兩邊算的相同   | `final_answer_cases.json` 加排除與自訂的案例，每一種形狀至少一例；#1350 的案例不改                             |
| 恰好一次       | `assert_two_last_actions_complete_once`、`assert_last_action_replays`、`assert_review_counts_hold`，兩種資料庫 |
| 沒有值也算解決 | 只剩排除的單位讓試標結束、正式標記能標記完成                                                                   |
| 看不出來       | 逐欄列出回應；標記員每一個回應在處置前後逐字相同；`leak_scan` 預設拒絕任何讀收尾的句子，只放行列出的整句       |
| 前一版的程式   | 收尾過的資料由前一版讀，見 `design.md` §Migration Plan                                                         |
| 真的走一遍     | 端對端：仲裁為兩者皆非、處置、定稿、回合結束、標記完成                                                         |

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`

由 `tasks.md` 1.3 先改成規劃：#1350 還沒合併，它的分支改了同一節。

| 節                  | 異動 | 摘要                                             |
| :------------------ | :--- | :----------------------------------------------- |
| 仲裁那一節之後      | 新增 | 最終例外：目前的結果、確認處置的順序、那時與現在 |
| §標記歷程           | 修改 | 例外收尾的快照；專案負責人什麼時候看得到         |
| §已知限制，上鎖的表 | 修改 | 加收尾一列                                       |

## 資料模型異動

- `docs/diagrams/architecture/data-table-dictionary.mdx`、`docs/diagrams/architecture/database-schema.er.json`：由 `tasks.md` 1.2 先改；`pnpm check:er` 要通過

| 表                                | 異動                                                                                                                                                                                                                                                                                                                                                                                        |
| :-------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `annotation_exception_resolution` | 新建，比字典原本的規劃少：`id`、`task_id`、`run_id`、`assignment_id`（FK 單位）、`vote_id`（FK 票）、`batch_no`、`action`、`reason`、`custom_answer`、`resolved_by_membership_id`（複合 FK）、`resolved_at`。唯一 `(assignment_id, batch_no, vote_id)`；索引 `(run_id, vote_id)`；CHECK 四種處置、`batch_no >= 1`、`custom_answer` 只在自訂時有值。只新增，兩種資料庫都有觸發器擋更新與刪除 |

- 輸出類型與鍵從票來，不再存一份；定案值從選擇算得出來（E3）
- 一個 migration，只建新表，不動別的表，SQLite 不必重建任何東西；接在 #1350 的 `c4a7e19d5b83` 之後
- **降版**：有任何收尾時拒絕；空的才還原得了

## 給使用者的介面說明

本次無共用元件異動（`app/core/` 不改）。

## 權限檢查點

| 動作             | 角色       | PRD 的格                                       | 另外的條件               |
| :--------------- | :--------- | :--------------------------------------------- | :----------------------- |
| 外框、清單、一項 | 專案負責人 | 「04 標記清單與標記工作區（審核與仲裁）」`R/E` | 一項：自己不欠標記       |
| 確認處置         | 專案負責人 | 同一列的 `E`，只用在例外池                     | 那一項開著、自己不欠標記 |
| 說明檔案（Q2）   | 專案負責人 | 同一列的 `R`                                   | 只有這一次執行釘住的版本 |

## 和 #1259 的交界

| #1259 做的                   | 從本單拿什麼                                                                    |
| :--------------------------- | :------------------------------------------------------------------------------ |
| 03-03 最終例外池的清單與入口 | `ExceptionRepository.open_exceptions`、處置畫面的網址                           |
| 負責人裁定                   | 選兩者皆非時就是同一種例外項，本單不必改；`ruler.role` 與 S268 的兩種寫法由它加 |
| 收尾完回到的那一塊           | 本單先回標記進度分頁的位置；那一塊與「已清空」由它做                            |

**在它之前不能出現的**：任何頁面上連到例外處置的連結。

## 待決

沒有只屬於設計的。Q1 到 Q6 見 `clarification.md`；這一份照建議寫。
