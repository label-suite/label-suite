# System Design

`listTasks` 多一個排序參數，順序由共用的 `ListSorting` 決定。沒有新表、新欄位或 migration，不改 `app/core/`。

## 分層與類別

```mermaid
classDiagram
  class list_tasks {
    <<router listing.py，修改>>
    +list_tasks(…, sort TaskListSort, limit int, offset int) ApiResponse~PaginatedResponse~TaskListItem~~
  }
  class TaskListQuery {
    <<schemas listing.py，修改>>
    +sort TaskListSort
  }
  class TaskListService {
    <<service listing.py，修改>>
    +list_tasks(principal Principal, query TaskListQuery, locale str) PaginatedResponse~TaskListItem~
  }
  class TASK_LIST_ORDER {
    <<service listing_order.py，新增的常數>>
    ListSorting~TaskRow~
  }
  class ListSorting {
    <<app/core/list_sorting.py，沿用>>
    +sort(rows Iterable~TaskRow~, choice str) list~TaskRow~
  }
  class TaskRepository {
    <<repository listing.py，修改>>
    +matching(scope TaskScope, filters TaskFilters) list~TaskRow~
  }
  list_tasks --> TaskListService
  list_tasks --> TaskListQuery
  TaskListService --> TASK_LIST_ORDER
  TaskListService --> TaskRepository
  TASK_LIST_ORDER --> ListSorting
```

- `TaskListSort` 是 `Literal` 的四個值，放 `schemas/listing.py`；預設值也在那裡，只寫一次
- `TaskRepository.matching` 取代 `page`：同樣的範圍、條件與欄位，不排序、不分頁。`TaskPage` 與另外數總數的那一句拿掉
- 搜過 `core/`：`ListSorting`、`text_key`、`exact_key` 已足夠，不新增共用元件，也不加 `ignore_imports`

### 讀取的步驟

1. 一句 `SELECT` 讀呼叫者看得到、而且符合條件的全部任務，欄位是現在的五個，加上「呼叫者是不是這個任務有效的專案負責人」（`TaskRow.leads`，同一句裡的一個 `EXISTS`；系統管理員的每一列都是否，因為他能不能刪除和這件事無關）
2. `TASK_LIST_ORDER.sort` 排好；`total` 就是列數
3. 切出這一頁，只替這一頁讀角色與矩陣，和現在相同

`list-sorting` 的做法是先讀排序的值、再讀這一頁的內容，並包在 `read_snapshot` 裡。這裡不必：看得到的每一欄都要用來決定同分，第一句就已經把整列讀回來了。列與總數來自同一句，本來就是同一刻的資料，所以**不需要第二句，也不需要快照**。讀列表的句數從兩句變一句，不隨頁次增加。

範圍的條件在這一句的 `WHERE` 裡，所以看不到的任務從來沒有進到排序，也不影響總數。

### 順序

| 選的欄位     | 值                       |
| :----------- | :----------------------- |
| `task_name`  | `text_key(name)`         |
| `updated_at` | 完整的時間；畫面只寫到日 |

同分依序比下面七項，方向固定，不隨選的方向改變。列表看得到的六欄都在裡面：

| 順序 | 欄位           | 方向與寫法                                             |
| :--- | :------------- | :----------------------------------------------------- |
| 1    | 更新時間       | 新到舊                                                 |
| 2    | 任務名稱       | `text_key`，由小到大                                   |
| 3    | 輸出類型       | 內部的值照任務設定的先後接成一個字串，再用 `exact_key` |
| 4    | 標記階段       | 試標、正式標記；草稿沒有階段，在最後                   |
| 5    | 狀態           | 狀態機的先後                                           |
| 6    | 有沒有「刪除」 | 有的在前；草稿，而且 `leads`                           |
| 7    | 任務名稱的原字 | `exact_key`；分開只差大小寫或全半形的名稱              |
| 最後 | 任務的識別碼   | 隨機的 UUID，由小到大；只決定上面全部相同的列          |

- **輸出類型不看是哪一種**：只把值當字串比，沒有任何一種的特例，名單多一種也不必改（Hard Rule 5）。不用翻譯後的名稱，換介面語言順序才不變。#1370 的設計建議用名單裡的位置；改用值本身，是因為名單上已經沒有的值也要分得出先後
- **有沒有「刪除」**：操作欄只有這一顆會不同，「編輯」每一列都有。系統管理員的每一個草稿都有「刪除」，不必分先後。`canDelete` 改用同一個 `leads` 決定，按鈕與先後來自同一刻的資料；`canViewDetail` 照舊只替這一頁讀角色與矩陣，它不改變畫面上的樣子，不列進同分
- **和現在的差別**：預設的順序仍是更新時間新到舊，但更新時間相同時不再直接依識別碼（而且原本是由大到小）。`test_newest_update_comes_first_and_ties_break_by_id` 要改寫

### 任務很多時

2026-12-24 試量，每個任務的設定含 80 個標籤，SQLite 與 PostgreSQL 16，負載 12 到 16（8 核），各 5 次，涵蓋兩種排序。**負載高於核心數，只看量級**：

| 看得到的任務 | 現在         | 新的做法（讀取加排序） | 事件迴圈最長停頓 | 記憶體峰值 |
| :----------- | :----------- | :--------------------- | :--------------- | :--------- |
| 200          | 3 到 6 ms    | 4 到 38 ms             | 30 ms            | 0.3 MB     |
| 1,000        | 4 到 10 ms   | 17 到 109 ms           | 95 ms            | 1 MB       |
| 5,000        | 7 到 38 ms   | 71 到 298 ms           | 240 ms           | 5 MB       |
| 20,000       | 13 到 173 ms | 539 到 1,434 ms        | 339 ms           | 18 MB      |

- 只有系統管理員會看到全部；平台成員只有自己參與的。數十人的實驗室是數百個任務，感覺不到差別
- 超過 5,000 列時 `ListSorting` 自己改在執行緒裡排，結果仍然正確，不拒絕、不截斷
- **不另存排序用的欄位**（system-analysis 待決 1）：要多一次升級，而且建立任務與改名都要多寫一個值，現在的規模用不到。之後要加時，契約與前端都不用改
- 不為預設的排序另走資料庫排序：同分要比名稱，文字不能交給資料庫排（`list-sorting`），兩條路也會排出不同的順序

## 前端：資料與元件交會的地方

樣子、文字與焦點見 `ui-design.md`。

| 地方                                  | 要做的                                                                                                                                                                      |
| :------------------------------------ | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `use-task-list-params.ts`             | 多一個 `sort`，用 `lib/list-sort.ts` 的 `readSort`、`writeSort`。和其他條件在同一個整理步驟處理：無效或等於預設的值從網址拿掉，**整理完才讀列表**，所以無效的值不會送到後端 |
| 同上，`setSort`                       | 和改篩選走同一條寫法：回第 1 頁、取代歷史紀錄、帶上搜尋框還沒套用的字；其他條件不變                                                                                         |
| 同上，`clearFilters`、`hasConditions` | 不碰也不看 `sort`                                                                                                                                                           |
| `toListTasksParams`                   | 不是預設時才送 `sort`。快取的鍵由參數產生，自然分得開                                                                                                                       |
| 切換語言                              | `sort` 留著；頁次超出時照現有的做法停在最後一頁                                                                                                                             |
| 篩選                                  | 沒選就是 `null`，和現在相同，所以網址與 API 的寫法都不變                                                                                                                    |

## 關鍵情境

### Scenario: 任務名稱依數字、英文、筆劃排序

03-01-S89；S90 同名的任務換頁走同一條路，由最後一項的識別碼決定。

```mermaid
sequenceDiagram
  participant Client
  participant Auth as require_permission
  participant Router as list_tasks
  participant S as TaskListService
  participant R as TaskRepository
  participant O as TASK_LIST_ORDER
  participant DB
  Client->>Auth: GET /api/v1/tasks?sort=task_name.asc
  alt 未登入
    Auth-->>Client: 401
  else 檢視任務列表那一格關掉
    Auth-->>Client: 403
  else sort 不在名單
    Router-->>Client: 422
  else 通過
    Auth->>Router: AccessGrant
    Router->>S: list_tasks(principal, query, locale)
    S->>R: matching(scope, filters)
    R->>DB: 一句 SELECT，範圍在 WHERE 裡
    R-->>S: 看得到而且符合的任務
    S->>O: sort(rows, "task_name.asc")
    O-->>S: 排好的列
    S->>DB: 只替這一頁讀角色與矩陣
    S-->>Router: 這一頁與總數
    Router-->>Client: 200
  end
```

## 測試

後端都在兩種資料庫上跑：

- S89 的七個名稱，中文與英文的 `Accept-Language` 順序相同；兩個方向；兩欄各一次
- S90：25 個看得到的內容完全相同的任務，兩頁合起來剛好 25 個
- 同分的七項各有一組只差那一項的任務，識別碼換成相反的先後，順序不變；「刪除」那一項是兩個草稿，呼叫者只是其中一個的專案負責人
- **看不到的任務不影響結果**：成員參與三個任務，平台上另有名稱排在它們前後與中間的任務；加進去之前與之後，每一種排序的 `items` 與 `total` 完全相同，回應裡沒有那些名稱
- 排序和關鍵字、三個篩選一起用；`offset` 超過總數仍是空頁
- 讀列表的句數是一句，不隨頁次與筆數改變
- 四個值以外的 `sort` 回 `422`；那一格關掉時同樣的請求回 `403`

實作後以正式的程式重量一次 5,000 個任務，寫進 issue。負載不超過核心數時，讀取加排序超過 0.5 秒就停下來回報。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`

還沒改；列進 `tasks.md`，在同一個 PR 依實作改好。前端的 `frontend-routes.mdx` 見 `ui-design.md`。

| 節              | 異動                        | 摘要                                                                                                                   |
| :-------------- | :-------------------------- | :--------------------------------------------------------------------------------------------------------------------- |
| §03-01 任務列表 | 說明、分層表、Class Diagram | 多一點「排序」：`service/listing_order.py` 與同分的順序；`TaskRepository.page` 換成 `matching`，不再由資料庫排序與分頁 |
| §決策紀錄       | 加一列                      | 這次的依據與異動                                                                                                       |

## 資料模型異動

本次無資料模型異動。

## 給使用者的介面說明

本次無共用元件異動。

## 權限檢查點

- `require_permission(task.list.view)` 不變，先於參數驗證
- 範圍不變：平台成員由有效的成員資格決定，系統管理員是全部未封存的；沒有參數能改變它
- 排序的依據全部是那一列看得到的欄位，任務列表不含標記結果、標準答案或測試集的任何資訊，所以標記員能用的這個端點沒有新的外露面
