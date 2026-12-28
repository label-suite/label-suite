# System Design

change `next-item-position`（issue #1483）的後端設計，脈絡基準是同目錄的 `system-analysis.md`。由 #1319 的規劃拆出，名稱照 `main` 的 `464481ad7`；`TK/` 是 `backend/app/modules/task/`，`BT/` 是 `backend/tests/`，`IT/` 是 `backend/tests/integration/task/`。

## 分層與類別

沒有新的檔案、端點或權限，Router 與 Service 的介面不變。

| 層         | 檔案                                 | 狀態 | 做什麼                                                        |
| :--------- | :----------------------------------- | :--- | :------------------------------------------------------------ |
| Model      | `TK/models/assignments.py`           | 修改 | `open_position` 與部分索引；類別說明寫出誰在什麼時候寫        |
| Repository | `TK/repository/publications.py`      | 修改 | `add_slots` 收清單位置，發布時寫入                            |
| Repository | `TK/repository/annotation_writes.py` | 修改 | `write_record` 在第一次送出時清空                             |
| Repository | `TK/repository/annotator_share.py`   | 修改 | `next_unsubmitted` 改走 `open_position`；簽章與其他讀取都不變 |
| Service    | `TK/service/publication.py`          | 修改 | 把同一份清單順序交給 `add_slots`                              |
| Service    | `TK/service/annotation_writes.py`    | 修改 | 只改說明：下一筆仍在寫入成立之後找，不拿鎖                    |

```mermaid
classDiagram
  direction LR
  class TaskAnnotationAssignment {
    <<model，修改>>
    +assignee_membership_id UUID | None
    +task_run_id UUID
    +open_position int | None
  }
  class AnnotationWriteService {
    <<service>>
  }
  class AnnotatorShareRepository {
    <<repository>>
    +next_unsubmitted(share ShareKey, after_item UUID) UUID | None
  }
  class AnnotationWriteRepository {
    <<repository>>
    +write_record(slot, before, values) AnnotationRecordRow
  }
  AnnotationWriteService --> AnnotationWriteRepository
  AnnotationWriteService --> AnnotatorShareRepository
  AnnotatorShareRepository ..> TaskAnnotationAssignment
  AnnotationWriteRepository ..> TaskAnnotationAssignment
```

## 找下一筆

送出之後找「下一筆還沒送出的」，現在要走過清單上已經送出的每一筆。改成記住位置，走一次索引就找到，讀取因此變快。

### 存什麼

`task_annotation_assignment` 多一欄 `open_position`（`integer`，可空）：這一筆**還等著送出**時，是它在那一次執行的清單位置；送出或排除之後是空的。

| 誰寫                                                              | 什麼時候                                                             | 寫什麼                                                |
| :---------------------------------------------------------------- | :------------------------------------------------------------------- | :---------------------------------------------------- |
| `TK/repository/publications.py` 的 `add_slots`                    | 發布                                                                 | 清單位置，和 `task_run_item.list_position` 同一份來源 |
| `TK/repository/annotation_writes.py` 的 `write_record`            | 一份作答第一次送出，同一交易。作廢後改派的人送出的是另一份，也會清空 | 空的；`updated_at` 寫回原值                           |
| 成員停用、移除時的 `release_unsubmitted`；之後的重新指派（#1258） | —                                                                    | 不必動。位置跟著名額，不跟著人                        |
| 之後的排除、讓已送出的作廢（#1258、#1259）                        | 同一交易                                                             | 排除寫空的；作廢已送出的要寫回清單位置                |

存草稿、草稿作廢、改過再送都不動它。它不是狀態：名額的狀態仍只由排除、紀錄與受派者推出（字典 §`task_annotation_assignment`），沒有任何畫面或數字讀它。

### 升版時補值

每一個名額都寫一次，照順序取第一個成立的，所以中斷之後重跑得到相同的值：

1. 有排除紀錄 → 空的
2. 有一份**目前是已送出**（`status = 'submitted'`）的作答 → 空的
3. 其他 → `task_run_item.list_position`

第 2 條只看狀態。**不得**看 `submitted_at`、有沒有審核單位，或「曾經送出過」：已送出的作答被作廢之後，那一份仍留著 `submitted_at` 與審核單位，名額卻要重新做。

| 名額                                                     | 補上的值 |
| :------------------------------------------------------- | :------- |
| 沒動過、存了草稿、草稿作廢後改派；有沒有人受派都一樣     | 清單位置 |
| 已送出；已送出而沒有人受派                               | 空的     |
| **已送出、作廢、改派**；之後只存了草稿；作廢過兩次又改派 | 清單位置 |
| 已送出、作廢、改派、**又送出**                           | 空的     |
| 已排除：沒送出過、有草稿、送出過、送出過而已作廢         | 空的     |

2026-12-28 在兩種資料庫升到最新的真實結構上，以上每一種各一列跑過這條規則，全部相符；降版、改派一筆、排除一筆、再送出一筆之後重新升版也相符。改成看 `submitted_at` 時，作廢後改派的三種都會變成空的，找下一筆就會漏掉。

### 怎麼找

部分索引 `ix_task_annotation_assignment_open`：`(assignee_membership_id, task_run_id, open_position) WHERE open_position IS NOT NULL`。

`next_unsubmitted` 仍是最多三句：剛送出那一筆的位置、往後第一筆、從頭到它之前的第一筆。後兩句以**三欄一起比較**的範圍查，並照同樣三欄排序取一筆：

- 三欄一起比較，是因為 PostgreSQL 的統計資料還沒跟上新的執行時，分開寫的條件會讓它選到別的索引。2026-12-28 用拋棄式的 PostgreSQL 16 試過（600,000 個名額、50 位成員、每位 12,000 個）：分開寫時 418 毫秒；一起比較時不到 0.1 毫秒，沒有統計、舊的統計、剛統計過都一樣
- 一位成員剛送出很多筆而資料庫還沒清理時，第一次會多走過索引裡的舊項目，同一個試驗是 26 毫秒，第二次 0.09 毫秒
- SQLite 3.45 對兩種寫法都走這個索引
- 沒有被排除仍以 `NOT EXISTS` 再確認一次，寫成外部合併會讓 PostgreSQL 先讀完全部再排序
- 試驗的表是簡化過的，正式的數字由 `tasks.md` 2.3 以真的表量

### 代價

- 發布時每一個名額多寫一個整數與一個索引項目；第一次送出多一句更新
- 位置錯了，找下一筆就會漏掉或重複。測試工具 `assert_open_positions` 逐一比對每一個名額，放進發布、送出、交接、退回草稿與升版的測試

## 關鍵情境

### Scenario: 往後找再從頭找

```mermaid
sequenceDiagram
  participant S as AnnotationWriteService
  participant W as AnnotationWriteRepository
  participant N as AnnotatorShareRepository
  participant DB
  S->>W: write_record（第一次送出）
  W->>DB: 寫紀錄；名額的 open_position 清空
  S->>DB: 歷程、審核單位、COMMIT
  S->>N: next_unsubmitted
  N->>DB: 剛送出那一筆的位置
  N->>DB: 索引：這個位置之後的第一筆
  opt 沒有
    N->>DB: 索引：從頭到這個位置之前的第一筆
  end
  N-->>S: 那一筆，或沒有
```

## 測試

| 驗什麼                                                   | 檔案                                             |
| :------------------------------------------------------- | :----------------------------------------------- |
| 升版、降版、再升版；中斷後重跑                           | `BT/integration/test_open_position_migration.py` |
| 每一個寫入的地方；每一種準備資料                         | `IT/test_open_positions.py`                      |
| 清單變長時做的事不變多；三種統計狀態；和逐筆找的結果相同 | `IT/test_next_item_volume.py`                    |
| 200,000 筆、50 位成員的時間                              | `scripts/measure-annotation-reads.mjs`           |

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`

| 節                            | 異動 | 摘要                     |
| :---------------------------- | :--- | :----------------------- |
| §找下一筆還沒送出的（規劃中） | 新增 | 存什麼、誰寫、怎麼找     |
| §04-02 儲存草稿與送出         | 修改 | 實作時校正找下一筆那一句 |
| §決策紀錄                     | 新增 | 一列                     |

## 資料模型異動

- 字典：`docs/diagrams/architecture/data-table-dictionary.mdx` §`task_annotation_assignment`
- ER：`docs/diagrams/architecture/database-schema.er.json`

| 表                           | 異動                 | Alembic 可逆                                                                         | SQLite 與 PostgreSQL 的差異                                                                                                                                   |
| :--------------------------- | :------------------- | :----------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `task_annotation_assignment` | 加一欄、一個部分索引 | 可以。降版拿掉索引與欄位；值全由清單、紀錄與排除推得，再升版會重新算出，沒有資料遺失 | 都是 `ADD COLUMN`、`DROP COLUMN`，不重建表（別的表以 `RESTRICT` 指向它）。SQLite 要先有一句寫入開啟交易，中斷後才不會停在一半，做法同 revision `c6f2a9d41b73` |

- 補值的規則見 §升版時補值；不動 `updated_at`。先補值、後建索引
- 不加 CHECK：值抄自 `task_run_item.list_position`，那一欄已經有；SQLite 加 CHECK 要重建表
- 上版時後端要先停：舊程式發布的執行不會有位置

## 給使用者的介面說明

本次無共用元件異動（`app/core/` 不改）。

## 權限檢查點

不變。找的仍只有呼叫者自己受派的，回應只有那一筆的識別碼。

## 待決

沒有。
