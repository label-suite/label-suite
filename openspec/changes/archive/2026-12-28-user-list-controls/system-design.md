# System Design

`listUsers` 多一個排序參數，做法和 #1371 相同（`openspec/changes/task-list-controls/system-design.md`，下稱「任務列表那張」）。沒有新表、新欄位或 migration，不改 `app/core/`。

## 分層與類別

```mermaid
classDiagram
  class list_users {
    <<router users.py，修改>>
    +list_users(…, sort UserListSort, limit int, offset int) ApiResponse~PaginatedResponse~ManagedUserData~~
  }
  class UserDirectoryService {
    <<service user_directory.py，修改>>
    +list_users(*, keyword str | None, role str | None, status AccountStatus | None, sort UserListSort, limit int, offset int) PaginatedResponse~ManagedUserData~
  }
  class USER_LIST_ORDER {
    <<service user_list_order.py，新增的常數>>
    ListSorting~ManagedUserData~
  }
  class ListSorting {
    <<app/core/list_sorting.py，沿用>>
    +sort(rows Iterable~ManagedUserData~, choice str) list~ManagedUserData~
  }
  class managed_user_data {
    <<service 函式，沿用>>
    +managed_user_data(user User, *, mail_configured bool) ManagedUserData
  }
  class ManagedUserRepository {
    <<repository managed_users.py，修改>>
    +matching(filters UserFilters) list~User~
  }
  list_users --> UserDirectoryService
  UserDirectoryService --> ManagedUserRepository
  UserDirectoryService --> managed_user_data
  UserDirectoryService --> USER_LIST_ORDER
  USER_LIST_ORDER --> ListSorting
```

- `UserListSort` 是 `Literal` 的六個值，和預設值一起放 `schemas/users.py`
- `ManagedUserRepository.matching` 取代 `search` 與 `count`：條件不變，不排序、不分頁。其他方法不動

### 讀取的步驟

1. 一句 `SELECT` 讀符合條件的帳號。沒有選狀態時，條件照舊排除已刪除的
2. 每一列先用 `managed_user_data` 換成回應的樣子，**再排**
3. `total` 是列數；切出這一頁

和任務列表那張一樣只有一句，所以列與總數是同一刻的資料，不需要快照。

**先換再排，是為了讓排序碰不到看不到的值。** `managed_user_data` 是把帳號變成回應的唯一入口：已刪除的帳號在這裡姓名與 Email 變成 `None`，只留短碼。`USER_LIST_ORDER` 收的型別是 `ManagedUserData`，資料庫裡的替代姓名、替代 Email（內含帳號識別碼）、密碼雜湊與 Google 識別根本不在裡面，寫錯也排不到。

### 順序

| 選的欄位     | 值                       | 已刪除的帳號   |
| :----------- | :----------------------- | :------------- |
| `name`       | `text_key(name)`         | 沒有值，排最後 |
| `email`      | `text_key(email)`        | 沒有值，排最後 |
| `created_at` | 完整的時間；畫面只寫到日 | 照常排         |

**電子郵件比的是存著的那個值**，也就是畫面上看到的：存檔時已經轉成小寫並正規化，`Bob@example.com` 存成 `bob@example.com`。所以不分大小寫，也不必另外處理。整個地址從第一個字比起，不拆開網域。

同分依序比下面九項，方向固定：

| 順序 | 看得到的內容             | 方向與寫法                                                                             |
| :--- | :----------------------- | :------------------------------------------------------------------------------------- |
| 1    | 建立時間                 | 新到舊                                                                                 |
| 2    | 姓名                     | `text_key`；沒有值在後                                                                 |
| 3    | 電子郵件                 | `text_key`；沒有值在後                                                                 |
| 4    | 系統角色                 | 系統管理員、平台成員                                                                   |
| 5    | 狀態                     | 啟用、停用、已刪除；「停用」「啟用」「刪除」按鈕也由它決定                             |
| 6    | 「停用」能不能按         | 不是 Seeder 管理員的在前                                                               |
| 7    | 有沒有「重發設定密碼信」 | 沒有的在前；啟用中而且尚未設定密碼才有。「信未寄出」的標記由它與部署的設定決定，不另列 |
| 8    | 短碼                     | `exact_key`；只有已刪除的帳號有                                                        |
| 9    | 姓名的原字               | `exact_key`                                                                            |
| 最後 | 帳號的識別碼             | 隨機的 UUID                                                                            |

- 第 6、7 項的值本來就在同一句 `SELECT` 裡，不多讀
- 未刪除的帳號 Email 不重複，已刪除的帳號短碼不重複，所以實際上走不到識別碼
- 選「已刪除」又依姓名或電子郵件排時，每一列都沒有值，順序就是建立時間、系統角色、短碼；兩個方向相同
- **和現在的差別**：建立時間相同時改依姓名，不再依識別碼。`test_the_newest_account_comes_first_and_equal_times_break_on_the_id` 要改寫

### 帳號很多時

2026-12-24 試量，負載 14 到 23（8 核），只看量級；依姓名排，SQLite 與 PostgreSQL 16 各 5 次：

| 帳號  | 現在       | 新的做法      | 事件迴圈最長停頓 |
| :---- | :--------- | :------------ | :--------------- |
| 100   | 2 到 14 ms | 3 到 19 ms    | 18 ms            |
| 1,000 | 2 到 7 ms  | 22 到 77 ms   | 72 ms            |
| 5,000 | 3 到 12 ms | 163 到 216 ms | 181 ms           |

PRD 的規模是數十人。不另存欄位、不拒絕也不截斷，理由同任務列表那張。

## 前端：資料與元件交會的地方

`use-user-list-params.ts` 的改法和任務列表那張的 `use-task-list-params.ts` 相同：`readSort`、`writeSort`，在既有的整理步驟處理，`setSort` 回第 1 頁並帶上搜尋框的字，`clearFilters` 與 `hasFilters` 不碰排序。不同的只有：

- 整理網址時照舊拿掉 `offset`、保留不認得的參數；`sort` 從此是認得的參數
- 狀態沒選時不送 `status`，後端就不列已刪除的帳號
- 新增、編輯、停用、刪除之後的重讀不變，用目前的排序

樣子、文字與焦點見 `ui-design.md`。

## 關鍵情境

### Scenario: 已刪除的帳號依姓名排序時順序固定

06-01-S107。S104 到 S106 走同一條路，差別只在有值。

```mermaid
sequenceDiagram
  participant Client
  participant Auth as require_permission
  participant Router as list_users
  participant S as UserDirectoryService
  participant R as ManagedUserRepository
  participant O as USER_LIST_ORDER
  participant DB
  Client->>Auth: GET /api/v1/users?status=deleted&sort=name.asc&offset=20
  alt 未登入
    Auth-->>Client: 401
  else 不是系統管理員
    Auth-->>Client: 403
  else sort 不在名單
    Router-->>Client: 422
  else 通過
    Auth->>Router: AccessGrant
    Router->>S: list_users(…, sort)
    S->>R: matching(filters)
    R->>DB: 一句 SELECT
    R-->>S: 25 個已刪除的帳號
    Note over S: managed_user_data：姓名與 Email 是 None，只有短碼
    S->>O: sort(rows, "name.asc")
    O-->>S: 都沒有值，依建立時間、角色、短碼
    S-->>Router: 第 21 到 25 個，total 25
    Router-->>Client: 200
  end
```

## 測試

兩種資料庫各跑一輪：

- S104 到 S107 的例子，三欄兩個方向；`status=deleted` 依姓名與電子郵件，兩個方向順序相同
- **已刪除的帳號不透露原本是誰**：兩組帳號的建立時間、角色與短碼相同，刪除前的姓名與 Email 相反；刪除後每一種排序的回應，順序都相同。另外把資料庫裡的替代值改掉，順序也不變
- 同分的每一項各有一組只差那一項的帳號，識別碼換成相反的先後，順序不變。這一項用單元測試直接排 `ManagedUserData`，因為 Email 與短碼在資料庫裡不會重複
- 沒有選狀態時沒有已刪除的帳號，`total` 不計
- 讀列表是一句；讀完沒有多出異動紀錄；平台成員帶任何 `sort` 都是 `403`
- `test_an_unknown_query_parameter_is_ignored` 用 `sort=name` 當不認得的參數，要換一個名字；`sort=name` 現在是 `422`

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`

還沒改；列進 `tasks.md`，在同一個 PR 依實作改好。

| 節                                  | 異動                                            | 摘要                                                                                 |
| :---------------------------------- | :---------------------------------------------- | :----------------------------------------------------------------------------------- |
| §account 的 service 表              | `user_directory.py` 改、加 `user_list_order.py` | `list_users` 先換成回應的樣子再排；同分的順序                                        |
| §account 使用者管理的 Class Diagram | 改                                              | `ManagedUserRepository` 的 `search`、`count` 換成 `matching`；`list_users` 多 `sort` |
| §決策紀錄                           | 加一列                                          | 這次的依據與異動                                                                     |

## 資料模型異動

本次無資料模型異動。

## 給使用者的介面說明

本次無共用元件異動。

## 權限檢查點

- `require_permission(admin.user_management.view)` 不變，先於參數驗證；平台成員在讀資料之前就被擋下
- 只讀，不寫稽核。log 不記排序用的值
- 排序的依據全部在回應裡，沒有新的外露面。這個端點沒有任何標記資料或標準答案，標記員也到不了
