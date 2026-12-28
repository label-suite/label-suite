# System Design

`getTaskMemberOverview` 多一個排序參數。順序由共用的 `ListSorting` 決定，只在平台排一次。沒有新表、新欄位或 migration，不改 `app/core/`。

## 分層與類別

```mermaid
classDiagram
  class get_task_member_overview {
    <<router members.py，修改>>
    +get_task_member_overview(…, sort MemberListSort, limit int, offset int) ApiResponse~TaskMemberOverviewData~
  }
  class TaskMemberReads {
    <<service member_reads.py，修改>>
    +overview(grant AccessGrant, sort MemberListSort, limit int, offset int) TaskMemberOverviewData
  }
  class MEMBER_LIST_ORDER {
    <<service member_list_order.py，新增的常數>>
    ListSorting~TaskMemberData~
  }
  class TaskMembershipRepository {
    <<repository memberships.py，修改>>
    +list_members(task_id UUID, sent_after datetime) list~MemberRow~
    +active_ids(task_id UUID, task_role TaskRole) tuple~UUID~
  }
  class ListSorting {
    <<app/core/list_sorting.py，沿用>>
    +sort(rows Iterable~TaskMemberData~, choice str) list~TaskMemberData~
  }
  get_task_member_overview --> TaskMemberReads
  TaskMemberReads --> TaskMembershipRepository
  TaskMemberReads --> MEMBER_LIST_ORDER
  MEMBER_LIST_ORDER --> ListSorting
```

- `MemberListSort` 是 `Literal` 的八個值，和預設 `joined_at.asc` 一起放 `schemas/members.py`
- `list_members` 取代 `page_members`：同一句 `UNION ALL`，不排序、不分頁；`MemberPage` 拿掉
- `active_ids`（分派用）一個字都不改，只把說明裡的「和 `page_members` 相同」改成自己寫明順序

### 讀取的步驟

全部包在一個 `read_snapshot` 裡，因為要讀好幾次：

1. 確認任務還在；一句讀出全部的成員資格與邀請，邀請過期與否以同一個現在時間判斷
2. 讀這些成員與名冊上審核員的帳號（`member_directory.accounts`，每 100 個一句）
3. 讀每一位審核員的負荷（`TASK_WORKLOAD.open_work`），再讀啟用中的專案負責人人數與審核指派的池
4. 每一列先用 `member_data` 換成回應的樣子，**再排**；`total` 是列數，切出這一頁

**先換再排**，理由和 #1372 相同：`MEMBER_LIST_ORDER` 只收 `TaskMemberData`，帳號識別碼、已刪除帳號的改寫值與「受邀的 Email 有沒有帳號」都不在裡面，寫錯也排不到。

句數和現在一樣不隨頁次改變；多的只有每多 100 位成員多一句讀帳號。審核指派那一塊照舊依名冊的順序，不受 `sort` 影響。

### 順序

專案負責人用 `ListSorting` 的 `pinned` 固定在最前面，兩個方向都是。

| 選的欄位      | 值                                                  | 沒有值                   |
| :------------ | :-------------------------------------------------- | :----------------------- |
| `name`        | `text_key(顯示的字)`：邀請用 `email`，成員用 `name` | 已刪除的帳號             |
| `review_load` | `review_load.pending`                               | `review_load` 是空值的列 |
| `joined_at`   | 完整的時間                                          | —                        |
| `last_active` | `last_activity_at`                                  | 空值                     |

同分依序比下面十一項，方向固定，沒有值的在後：

| 順序 | 看得到的內容   | 方向與寫法                                     |
| :--- | :------------- | :--------------------------------------------- |
| 1    | 加入時間       | 舊到新，和固定順序相同                         |
| 2    | 顯示的字       | `text_key`                                     |
| 3    | 電子郵件       | `text_key`                                     |
| 4    | 任務角色       | 專案負責人、審核員、標記員                     |
| 5    | 狀態           | 啟用、停用、邀請中、邀請已過期；按鈕也由它決定 |
| 6    | 待審筆數       | 少到多                                         |
| 7    | 已指派筆數     | 少到多；「N 筆 · M 待審」的 N                  |
| 8    | 最後活動       | 新到舊                                         |
| 9    | 短碼           | `exact_key`；只有已刪除的帳號有                |
| 10   | 顯示的字的原字 | `exact_key`                                    |
| 11   | 電子郵件的原字 | `exact_key`                                    |
| 最後 | 那一列的識別碼 | 成員資格或邀請的隨機 UUID                      |

- 同一個人的兩列差在任務角色，所以一定分得出先後，不必看識別碼
- 有沒有帳號不影響任何一項：邀請那一列兩種情況的十一項都相同
- 「最後一位啟用中的專案負責人」由任務角色、狀態與整張清單的人數決定，不必另列

### 成員很多時

一個任務的成員是數人到數十人。要讀完整張清單才能排：1,000 列大約是帳號 10 句、其他不變。不另存欄位，也不拒絕或截斷；超過 5,000 列時 `ListSorting` 自己改在執行緒裡排。實作後量一次，見 `tasks.md`。

## 前端：資料與元件交會的地方

| 地方                        | 要做的                                                                                                                                      |
| :-------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------ |
| `use-member-list-params.ts` | 多 `mm_sort`，用 `lib/list-sort.ts` 讀寫；放進 `usePageParams` 的 `tidyOwn`，和 `mm_page`、`mm_limit` 同一次整理與寫入。`setSort` 回第 1 頁 |
| `use-member-list.ts`        | 查詢參數多 `sort`，不是預設時才送；`keepPreviousData` 照舊，換排序時舊的列留著                                                              |
| `use-task-detail-params.ts` | 沒有專案負責人角色的人被導回概覽時，`mm_sort` 和 `mm_page`、`mm_limit` 一起拿掉                                                             |
| `member-list-panel.tsx`     | 停用、移除的影響還在查時換了排序，和換頁一樣丟掉那次查詢，不突然跳出確認視窗                                                                |

樣子、文字與焦點見 `ui-design.md`。

## 關鍵情境

### Scenario: 排序看不出邀請的 Email 有沒有帳號

03-03-S473。

```mermaid
sequenceDiagram
  participant Client
  participant Auth as require_permission
  participant Router as get_task_member_overview
  participant S as TaskMemberReads
  participant R as TaskMembershipRepository
  participant D as member_directory
  participant O as MEMBER_LIST_ORDER
  Client->>Auth: GET /tasks/{taskId}/task-member-overview?sort=name.asc
  alt 未登入、沒有角色、不能管理成員
    Auth-->>Client: 401、404、403
  else sort 不在名單
    Router-->>Client: 422
  else 通過
    Router->>S: overview(grant, sort, limit, offset)
    S->>R: list_members(task_id, sent_after)
    R-->>S: 成員資格與邀請；邀請沒有帳號識別碼
    S->>D: accounts(成員與名冊的帳號)
    Note over S: member_data：邀請只有 Email，不查它有沒有帳號
    S->>O: sort(rows, "name.asc")
    O-->>S: 邀請依 Email 排
    S-->>Router: 這一頁、總數、審核指派
    Router-->>Client: 200
  end
```

## 測試

兩種資料庫都跑：

- S471～S475、S483 的例子，四欄兩個方向；專案負責人兩位時彼此照選的排序
- S473：同一張清單，受邀的 Email 分成沒有帳號、有帳號（姓名在最前與最後各一次）；八種排序的回應，除了時間與追蹤編號逐字相同
- 已刪除的帳號：把改寫值改成相反的先後，八種排序都不變
- 同分的每一項各一組，識別碼對調後先後不變；同一個人兩個角色的兩列
- S476：四種排序各讀一次之後開始正式標記，分派和沒有讀過相同
- 讀取期間另一條連線改名、停用、移除、接受邀請：這一次的列、總數與名稱都是之前的
- 句數不隨頁次改變；審核員、標記員、系統管理員與別的任務的負責人帶任何 `sort` 都拿不到姓名

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`

還沒改；列進 `tasks.md`，在同一個 PR 依實作改好。

| 節                                        | 異動   | 摘要                                                                                             |
| :---------------------------------------- | :----- | :----------------------------------------------------------------------------------------------- |
| §03-03 成員管理的端點表、分層表、Class 圖 | 修改   | `sort`；`page_members` 換成 `list_members`；`service/member_list_order.py`；整個讀取在同一個快照 |
| §決策紀錄                                 | 加一列 | 這次的依據與異動                                                                                 |

## 資料模型異動

本次無資料模型異動。

## 給使用者的介面說明

本次無共用元件異動。

## 權限檢查點

- `require_permission(task.members.manage)` 不變，先於參數驗證
- 排序的依據全部在回應裡，沒有新的外露面；審核指派與邀請的規則不變
- 沒有標記結果或標準答案；標記員到不了這個端點
