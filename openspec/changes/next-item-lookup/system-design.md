# System Design

`TK/` 是 `backend/app/modules/task/`，`IT/` 是 `backend/tests/integration/task/`。名稱照 `main` 的 `44491a3c1`。

## 先量過

2026-12-31 在 SQLite 與拋棄式的 PostgreSQL 16 上，以真的表與 `tests/support/annotation_volume.py` 的資料量，每一格是三到五次裡最慢的。「走過」是資料庫看過的列數，由 `rows_visited` 數，看值與不看值的計畫都數。統計停在前一個執行，是最常見的壞狀態。

**找下一筆**，只剩清單最後一筆沒送出（最慢的情況）：

| 自己的名額 | 資料庫與統計               | 現在                    | 改寫後                 |
| ---------: | :------------------------- | :---------------------- | :--------------------- |
|      4,000 | PostgreSQL，停在前一個執行 | 6.5 秒，走過 3,200 萬列 | 31 毫秒，最多 1.4 萬列 |
|      4,000 | PostgreSQL，剛統計過       | 13 毫秒                 | 19 毫秒                |
|     12,000 | PostgreSQL，停在前一個執行 | 沒有量，會到好幾分鐘    | 41 毫秒，最多 3.8 萬列 |
|     12,000 | PostgreSQL，剛統計過       | 30 毫秒                 | 59 毫秒                |
|      4,000 | SQLite                     | 沒有量                  | 14 毫秒                |
|     12,000 | SQLite                     | 52 毫秒                 | 52 毫秒                |

還有很多沒做、下一筆就在旁邊時，改寫後在兩種資料庫都是 2 到 15 毫秒。

**數名額**，都已送出、30 個排除：

|  名額 | 資料庫與統計             | 現在                  | 改寫後                 |
| ----: | :----------------------- | :-------------------- | :--------------------- |
| 2,000 | PostgreSQL，以為表是空的 | 1.0 秒，走過 400 萬列 | —                      |
| 8,000 | PostgreSQL，以為表是空的 | 沒有量                | 17 毫秒，走過 1.6 萬列 |
| 8,000 | PostgreSQL，剛統計過     | 16 毫秒               | 14 毫秒                |
| 8,000 | SQLite                   | 21 毫秒               | 23 毫秒                |

這是開發者電腦上的小量資料，只用來選做法；過不過以 GitHub 的主機量 200,000 筆為準。

## 分層與類別

Router、Service 的介面與資料表都不變。契約只多 `cycleNo` 與 `roundNo`（`clarification.md` Q6、`api-contract.md`）：由 `AnnotationTaskRow.numbers` 給，和找到執行的那一句一起讀出來。

| 層         | 檔案                                      | 異動 | 做什麼                                                                              |
| :--------- | :---------------------------------------- | :--- | :---------------------------------------------------------------------------------- |
| Repository | `TK/repository/next_item.py`              | 新增 | `NextItemRepository.next_unsubmitted`，由 `annotator_share.py` 搬來並改寫；簽章不變 |
| Repository | `TK/repository/annotator_share.py`        | 修改 | 拿掉 `next_unsubmitted` 與只有它用的 `_listed`（檔案已 431 行）                     |
| Repository | `TK/repository/run_progress.py`           | 修改 | `slot_counts` 改寫；`SlotCounts` 不變                                               |
| Service    | `TK/service/annotation_writes.py`         | 修改 | 只換 repository                                                                     |
| Migration  | `backend/alembic/versions/` 一個 revision | 新增 | 三張表多久重新統計，見 §重新統計                                                    |

```mermaid
classDiagram
  class AnnotationWriteService {
    <<service>>
  }
  class NextItemRepository {
    <<repository，新增>>
    +next_unsubmitted(share ShareKey, after_item UUID) UUID | None
  }
  class RunProgressRepository {
    <<repository>>
    +slot_counts(task_id UUID, run_id UUID) SlotCounts | None
  }
  AnnotationWriteService --> NextItemRepository
```

## 找下一筆

三段，和清單多長無關：

1. **剛送出那一筆的位置**：以資料的識別碼查，執行以 `coalesce` 比。現在這一句在統計過期時會走過整份清單
2. **就近找**：這個位置之後的 500 個位置裡，第一個是自己的、沒排除、還沒送出的。起點以 `(執行, 位置)` 兩欄一起比較，照同樣兩欄排序、取 500 列，用 `(task_run_id, list_position)` 的唯一鍵；每一個位置再各問一次名額。500 直接寫在句子裡、不當成參數：不看值的計畫不知道一段範圍或參數有多窄，會把整份清單讀一次（二十萬筆在 GitHub 的主機上多約 0.08 秒），寫成數字它就知道。清單的尾端之後是別次執行的位置，以執行濾掉
3. **就近沒有才問整份**：自己的名額各看一次（`own_slots` 的條件，由受派者的索引開始，不看別人的），以 `has_no_exclusion` 與 `of_submission` 各查一列，**扣掉剛送出的那一筆**，留下還沒送出的，這時才查位置，取「在後面的優先，再依位置」的第一筆

**實作時**：第 2、3 段寫在同一句的 `coalesce` 裡，前一段找到時資料庫不算後一段，所以總共兩句，10 筆和 200,000 筆時相同（規格要求句數相同，既有的測試守著）。

為什麼兩段：只做第 3 段時，自己還有很多沒做就要查很多位置（8,000 個約 45 毫秒），比現在慢；只做第 2 段時，快做完的人找不到。500 是 50 位成員時預期有 10 個是自己的，是常數，不讓人設定。

- 用的條件都是已有的：`own_slots`、`has_no_exclusion`、`of_submission`。部分索引的字用 `constant`；已知執行時不比 `task_id`
- **順序與結果不變**：第 2、3 段合起來，就是「往後第一筆，到尾端從頭找」。剛送出的那一筆永遠不是答案，和現在的 `>` 與 `<` 相同：它在送出之後馬上被作廢、又變回還沒送出時，也不會把人帶回同一筆。已儲存的算還沒送出，被排除的與別人的不算
- 不讀別人的名額有幾個（Hard Rule 6）：第 2 段看的是固定 500 個位置，不因別人做了多少改變

### 沒有選的：第 2 段的另外兩種寫法

都試過（清單 8,000、自己 800 個）：逐一列出 500 個位置去查，統計停在前一個執行時變成 400 萬列、0.75 秒；沿用 `items_at` 先查 100 個位置再查名額，要多一句，而且組句子就要 40 到 130 毫秒。範圍的寫法是 2 到 15 毫秒。

### 沒有選的：名額上存位置

`feat/next-item-position`（2026-12-28）的規劃：名額多一欄「還等著送出時的清單位置」與部分索引。試過不到 0.1 毫秒，什麼統計都一樣。但要一次補值的遷移、上版時停後端，而且發布、第一次送出、排除（#1258）與作廢（#1258）都要記得維護；忘一處就會漏掉一筆，或太早說「全部送完」。改寫查詢在小量資料上已經低於目標，不值得這個代價。

## 數名額

現在是名額外部合併排除與紀錄。資料庫把表記成「0 列、但有頁」時，每個索引看起來一樣好，它可能替每個名額走過全部紀錄。

改成**只留一個索引可選**：仍是名額外部合併已送出的紀錄，但紀錄的狀態也以 `coalesce` 比，和名額的執行一樣，別的索引就都用不上，只剩「一個名額的紀錄」那個整個鍵的部分索引（它要的「不是作廢」照原字寫）。資料庫以為表是空的時照這個鍵各查一列；統計正確時仍是各讀一次的雜湊合併。

- **排除**用 `beside_exclusions`（#1479 的完整外部合併）放在旁邊：它是真的表、有索引，SQLite 也快；別的任務的排除沒有這次執行的名額，不數
- 判斷的順序不變：已排除、已送出、沒有人受派、其他
- 一次執行一個名額都沒有時仍回 `None`
- **實作時改過**：原本規劃三邊以 `UNION ALL` 疊起來依名額分組。它在統計不對時最快，但剛統計過時比現在慢四到八成，而這一句在任務的鎖裡（開發者的電腦，PostgreSQL，毫秒）：

|    名額 | 統計     | 改之前 | 分組 | 採用的 |
| ------: | :------- | -----: | ---: | -----: |
|  60,000 | 剛統計過 |     47 |   67 |     47 |
|  60,000 | 沒統計過 |    172 |   67 |    162 |
| 120,000 | 剛統計過 |     63 |  113 | 沒有量 |

- 由 `slot_state` 比對兩邊說法相同的既有測試照舊

## 重新統計

PostgreSQL 在一張表改了 10% 才重新統計。平台累積到約 600 萬列之後，一個 60 萬份的任務做完它可能還不知道，審核員的摘要會由 2.4 秒變成 7.6 秒（#1479 量的，上限 5 秒）。

- 一個 revision：`task_annotation_assignment`、`annotation_record`、`annotation_review_unit` 設 `autovacuum_analyze_scale_factor = 0.01`（Q4）
- 門檻是比例加上 `autovacuum_analyze_threshold`（資料庫的預設，通常 50 列），那一個不改
- 只在 PostgreSQL 執行，SQLite 什麼都不做，但版本照樣前進；降版以 `RESET` 還原成資料庫的預設
- 這個設定不鎖讀寫，也不動任何一列。Alembic 的比對看不到它，由遷移的測試讀 `pg_class.reloptions` 守著，並在三個 model 的類別說明各寫一句

## 關鍵情境

### Scenario: 往後找再從頭找

```mermaid
sequenceDiagram
  participant S as AnnotationWriteService
  participant N as NextItemRepository
  participant DB
  Note over S,DB: 寫入已經 COMMIT，沒有拿著鎖
  S->>N: next_unsubmitted(share, after_item)
  N->>DB: 剛送出那一筆的位置
  N->>DB: 之後 500 個位置裡第一個自己還沒送出的
  opt 沒有，同一句的後半
    N->>DB: 自己的名額各看一次，在後面的優先
  end
  N-->>S: 那一筆，或沒有
```

## 測試

| 驗什麼                                                                                                                               | 檔案                                                                     |
| :----------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------- |
| 走過的列數不超過自己的名額與清單合計的三倍；一般計畫、通用計畫、沒統計、停在前一個執行、剛統計過                                     | `IT/test_next_item_volume.py`（新）                                      |
| 送出之後的那一句放回來一起查，拿掉現在的排除                                                                                         | `IT/test_run_progress_volume.py`                                         |
| 表清空後統計成 0 列、再寫入一次執行，數名額只走一次                                                                                  | `IT/test_run_progress_volume.py`                                         |
| 結果和**舊的查詢**相同：隨機的份數、草稿、排除、受派者，剛送出的那一筆已送出與又變回還沒送出各一半；舊的兩句原樣留在測試裡當比對基準 | `IT/test_next_item.py`（新）                                             |
| 整段 `next_unsubmitted` 的經過時間（組句子、編譯、每一句與中間）                                                                     | `BT/support/submission_probe.py`、`scripts/measure-annotation-reads.mjs` |
| 設定在、降版還原、SQLite 不動                                                                                                        | `backend/tests/integration/test_statistics_settings_migration.py`（新）  |

造統計狀態用 `tests/support/table_statistics.py` 的 `counted_by_hand`；加一個「寫入、刪光、統計、再寫入」的輔助。SQLite 用 `run_walked_per_row` 與 `scanned_per_row`。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`

| 節                             | 異動 | 摘要                                                                                              |
| :----------------------------- | :--- | :------------------------------------------------------------------------------------------------ |
| §04-02 儲存草稿與送出          | 修改 | 「很長的清單要走一秒以上」改成現在的做法；檔案表與類別圖的 `next_unsubmitted` 換到 `next_item.py` |
| `RunProgressRepository` 那一節 | 修改 | 名額怎麼數                                                                                        |

由實作的 task 改。

## 資料模型異動

- 字典：`docs/diagrams/architecture/data-table-dictionary.mdx`（三張表的說明各一句）
- ER：不變，沒有欄位、索引或限制的異動

| 表       | 異動           | Alembic 可逆  | SQLite 與 PostgreSQL 的差異 |
| :------- | :------------- | :------------ | :-------------------------- |
| 上述三張 | 重新統計的比例 | 可以，`RESET` | 只有 PostgreSQL 有          |

## 給使用者的介面說明

本次無共用元件異動。

## 權限檢查點

不變。找的仍只有呼叫者自己受派的，回應只有那一筆的識別碼；沒有答案、切分或測試集記號。
