# System Design

下限由 2 改成 1，預設值仍是 2。一個 migration 改兩張表的檢查；概覽多一個布林，告訴前端是不是真的只有 1 位標記員。沒有新表、新欄位、新端點或新錯誤碼。

## 分層與類別

```mermaid
classDiagram
  class Task {
    <<model tasks.py，修改>>
    MIN_ANNOTATORS_FLOOR = 1
    DEFAULT_MIN_ANNOTATORS = 2
  }
  class TaskSampleSnapshot {
    <<model sample_snapshots.py，修改>>
    CHECK 用同一個 MIN_ANNOTATORS_FLOOR
  }
  class TaskSectionUpdateService {
    <<service section_update.py，沿用>>
    檢查讀 MIN_ANNOTATORS_FLOOR
  }
  class TaskPublicationOptionData {
    <<schema overview.py，修改>>
    +single_annotator bool
  }
  class TaskOverviewService {
    <<service overview.py，修改>>
    -_single_annotator(status, facts, outputs, rows) bool
  }
  class TrialRoundRepository {
    <<repository rounds.py，修改>>
    +submitter_count(run_id UUID) int
  }
  TaskSectionUpdateService --> Task
  TaskOverviewService --> TrialRoundRepository
  TaskOverviewService --> TaskPublicationOptionData
```

- 下限與預設拆成兩個常數，都在 `models/tasks.py`；欄位的 `default` 與 `server_default` 用預設，檢查用下限
- 搜過 `app/core/` 與 `task` 模組：沒有「幾個人送出過」的讀法；`run_progress.py` 只數作業，不數人
- `overview.py` 放不下（400 行）時，把判斷放進新檔 `service/single_annotator.py`

## 是不是只有 1 位標記員

`publications` 的每一項多一個 `single_annotator`，同一次回應裡每一項相同。不是條件，不影響 `can_publish`。

| 任務狀態      | 全部成立才是真                                                                                                    |
| :------------ | :---------------------------------------------------------------------------------------------------------------- |
| 草稿          | 存著的最少標記者數是 1；啟用中的標記員恰好 1 位；目前設定的輸出類型至少有一種有自動指標                           |
| 等待 IAA 確認 | 最新回合的清單凍結的是 1；IAA 已算完；那一回合有送出紀錄的恰好 1 個人；那一回合凍結的輸出類型至少有一種有自動指標 |

- 「有自動指標」：草稿看 `OutputTypeCatalog.iaa_metric(key)`，回合看凍結的 `metric`。不比對任何輸出類型的名字，新增一種不必改（Hard Rule 5）
- 「送出過標記的」：那個 run 裡狀態是 `submitted` 的紀錄，依作者的成員資格接到帳號，數不同的帳號。用帳號不用成員資格：同一個人移除後重新加入仍是 1 個人
- 前面幾項不成立就不查人數，所以 2 位以上的任務一句查詢都不多
- 讀取都在概覽既有的 `read_snapshot` 裡，和其他數字是同一刻的資料
- 不成立就是假：從來沒有人送出（全部被排除）也是假，那一句「只有 1 位」不是真的

**為什麼由平台判斷**：前端缺兩份資料，而且條件有四個，分散在兩邊容易寫得不一樣。考慮過只回人數、由前端組合：前端還要另外知道輸出類型有沒有指標，草稿時要多讀一個端點。

## Migration

一個 revision，接在開工時 `main` 的 head 之後（今天規劃的是 #1295 的 `f4b7d2c81e63`），只改兩張表的檢查與欄位說明。

| 層         | 怎麼改                                                                                            |
| :--------- | :------------------------------------------------------------------------------------------------ |
| PostgreSQL | 同一個交易裡刪掉舊的檢查、加同名的新檢查，更新兩個欄位的說明                                      |
| SQLite     | 照 [SQLite 官方文件](https://www.sqlite.org/lang_altertable.html#otheralter) 改表的定義文字，見下 |

**SQLite 為什麼不重建表**：`task` 與 `task_sample_snapshot` 都被別的表以 RESTRICT 指著，外鍵開著時不能先丟舊表；延後檢查也不行，`COMMIT` 時會失敗（2026-12-24 用專案的 Python 試過兩種）。用「加新欄、刪舊欄」也不行：清單那張表的檢查寫在表上，刪欄會被拒絕。

做法，在 migration 的同一個交易裡：

1. 讀 `sqlite_master` 裡這兩張表的定義，確認舊的檢查文字各恰好出現一次；不是就丟錯，什麼都不改
2. `PRAGMA writable_schema=ON`，只把那一段文字換成新的，欄位、資料與索引都不動
3. `PRAGMA schema_version` 加一，讓每條連線重讀定義；`writable_schema=OFF`
4. `PRAGMA integrity_check` 要是 `ok`，`PRAGMA foreign_key_check` 不得有任何一列，資料表、索引與觸發器的名單要和改之前相同；否則丟錯、整個交易回復。升級與降級都做

寫法照 #1295 的 migration `f4b7d2c81e63`：它用同樣的方式改 `dataset_version` 的定義，`_edit_definition` 與 `_prove` 就是上面的 1 到 3 與 4。每個 revision 不 import 別的 revision，所以照樣寫一份，表名當參數。

已用 `main` 的資料庫試過：提交後 1 存得進、0 被擋；回復後和原本相同；完整性與外鍵檢查都乾淨。改的是檢查，不是欄位，所以存著的資料格式不受影響，這正是官方文件允許的情況。migration 的 docstring 寫明為什麼只能這樣（B5 的例外）。

**降級**：先數 `task` 與 `task_sample_snapshot` 裡小於 2 的列，含已封存的任務。有任何一列就停下，說明各有幾列，什麼都不改；沒有就反過來做同樣的步驟。不替使用者把 1 改成 2：試標清單是發布當時的紀錄，不能改寫，而且改了之後指派也對不上。中途失敗整個回復，可以重跑。

既有的列都大於等於 2，升級不會失敗，也不必回填。

## 關鍵情境

### Scenario: 一位標記員的回合算不出 IAA

03-03-S452；S458 的 (2) 走同一條，差別在送出過的有 3 個人。

```mermaid
sequenceDiagram
  participant Client
  participant Auth as require_permission
  participant S as TaskOverviewService
  participant R as TrialRoundRepository
  participant DB
  Client->>Auth: GET /tasks/{taskId}/task-overview
  alt 未登入、沒有角色、只有標記員
    Auth-->>Client: 401、404、403
  else 專案負責人或審核員
    Auth->>S: AccessGrant
    S->>DB: 任務、週期、條件、回合（既有）
    alt 專案負責人，等待 IAA 確認，最新回合一筆一個人、已算完、有指標
      S->>R: submitter_count(run)
      R->>DB: 數不同的帳號
      R-->>S: 1
      S-->>Client: publications 每一項 singleAnnotator true
    else 專案負責人，其他情況
      S-->>Client: singleAnnotator false
    else 只有審核員
      S-->>Client: publications 是 null
    end
  end
```

## 測試

兩種資料庫都跑：

- migration：升、降、再升；資料庫裡先有一列外鍵指不到東西時，升級與降級都停下、定義不變；有任務是 1、只有試標清單是 1、已封存的任務是 1，各停下降級而且什麼都沒改；升級前後兩張表的每一列、索引、外鍵與其他檢查都相同；第二條已經開著的連線也用新的檢查
- `single_annotator`：上表每一項單獨不成立時都是假；同一個人重新加入仍是 1 個人；審核員拿不到
- 真的 IAA 計算（`worker` 的路徑，不用替身）：單一標籤、單一與多標籤、序列標註、自由文字各一次，1 位標記員送出後都是算完，之後開始正式標記成功
- 2 位與 3 位的任務：回應除了多一個 `singleAnnotator: false` 都和以前相同，查詢句數不變

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`

還沒改；列進 `tasks.md`，在同一個 PR 依實作改好。前端的見 `ui-design.md`。

| 節                                      | 異動   | 摘要                                                 |
| :-------------------------------------- | :----- | :--------------------------------------------------- |
| 概覽那一節（§03-03，`getTaskOverview`） | 修改   | 多 `singleAnnotator`、怎麼判斷、什麼時候才多一句查詢 |
| 抽樣設定那一節                          | 修改   | 下限與預設是兩個常數                                 |
| §決策紀錄                               | 加一列 | 這次的依據與異動                                     |

## 資料模型異動

- 字典：`docs/diagrams/architecture/data-table-dictionary.mdx`
- ER：`docs/diagrams/architecture/database-schema.er.json`

| 表                     | 異動 | 欄位／索引                                 | 波及的表 | Alembic migration 可逆    | SQLite 與 PostgreSQL 的差異      |
| :--------------------- | :--- | :----------------------------------------- | :------- | :------------------------ | :------------------------------- |
| `task`                 | 修改 | `min_annotators` 的檢查 `>= 1`；預設仍是 2 | 無       | 可以；有小於 2 的列時停下 | SQLite 改定義文字，見 §Migration |
| `task_sample_snapshot` | 修改 | `min_annotators` 的檢查 `>= 1`             | 無       | 同上                      | 同上                             |

表數與欄數不變。盤點總帳 `data-field-inventory.mdx` 的「大於等於 2」一起改。

## 給使用者的介面說明

本次無共用元件異動。

## 權限檢查點

- 儲存、發布與概覽的權限都不變；`single_annotator` 在 `publications` 裡，只有專案負責人拿得到
- 只回一個布林，不回送出的人數、姓名或識別碼
- 標記員到不了概覽與設定，沒有新的外露面；讀的是紀錄的狀態與作者，不讀答案（Hard Rule 6）
