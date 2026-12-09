# System Design

本 change 實作規格 03-01 任務列表的後端：讀列表（搜尋、三個篩選、排序、分頁）、讀篩選器選項與「新增任務」入口的可見性、刪除（移到封存）草稿任務。新增業務模組 `task`，資料表落地 `task`（分批）、`task_config_version`、`task_membership` 三張。範圍與邊界以 `system-analysis.md` 為準；14 條待決問題尚未由 clarification 裁定，下文每一處依賴它們的地方都寫「依 clarification 待決問題第 N 條，暫採讀法 X」，彙整在最後一節「依賴 clarification 的設計點」。

端點名稱與路徑是本設計的暫定值，由 `api-contract.md` 定案：

| 暫定 operationId           | 暫定路徑                               | 用途                                                              |
| :------------------------- | :------------------------------------- | :---------------------------------------------------------------- |
| `listTasks`                | `GET /api/v1/tasks`                    | 列表：關鍵字、輸出類型、標記階段、狀態、`limit`、`offset`         |
| `getTaskListAccess`        | `GET /api/v1/task-list-access`         | 「新增任務」入口是否顯示（與列表是否讀得到無關）                  |
| `getTaskOutputTypeCatalog` | `GET /api/v1/task-output-type-catalog` | 篩選器與標籤用的輸出類型名單（key、順序、依語言的名稱、標籤分組） |
| `deleteTask`               | `DELETE /api/v1/tasks/{taskId}`        | 把草稿任務移到封存，成功 `204`                                    |

## 元件清單

模組目錄 `backend/app/modules/task/`，一個業務模組一個資料夾；`task` 與其他業務模組沒有 import 關係，所以不新增 `ignore_imports`（使用者姓名、頭像這次不顯示；`users` 只以資料庫層的 FK 參照，不 import `account`）。

| 層         | 元件（檔案）                                                                                                                                                             | 職責                                                                                                                                                                                                                                                                                                                  | 新增／沿用                                                   |
| :--------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------- |
| Router     | `TaskRouter`（`router.py`）                                                                                                                                              | 四個端點；`list_tasks` 逐一宣告 query 參數（沒宣告的參數被忽略，所以「要看哪些人的任務」之類的參數不會進到 service）；掛 `require_permission(task.list.view)`；取呼叫者的語言傳給 service；`delete_task` 呼叫 `utc_now()` 後把 `now` 傳給 service；成功外層用 `ok()`，列表與選項回 `Cache-Control: private, no-store` | 新增；`require_permission`、`ok`、`utc_now` 沿用 `app/core/` |
| Service    | `TaskListService`（`service/listing.py`）                                                                                                                                | 依呼叫者的系統角色決定可見範圍（平台成員只看自己有效參與的、系統管理員看全部未封存的）；把關鍵字展開成「名稱、狀態集合、輸出類型集合」三種條件；組出回應的 allowlist 欄位與每列的 `canDelete`、`canViewDetail`；`options` 算「新增任務」是否顯示                                                                      | 新增                                                         |
| Service    | `TaskArchiveService`（`service/archiving.py`）                                                                                                                           | 刪除草稿任務：以一個條件式 `UPDATE` 封存，沒更新到列時依固定順序判斷 404、403、409；自己 commit                                                                                                                                                                                                                       | 新增                                                         |
| Service    | `build_keyword_match`（`service/search.py`）                                                                                                                             | 純函式：把關鍵字依語言比對狀態、標記階段、輸出類型的內部值與顯示文字，回 `KeywordMatch`；逐欄比對，不跨欄湊字                                                                                                                                                                                                         | 新增                                                         |
| 設定       | `OutputTypeCatalog`（`output_types.py` 與 `output_types.json`）                                                                                                          | 八種輸出類型的 key、順序與中英文名稱，來自資料檔，不在程式裡寫八個分支（Hard Rule 5）；03-02 沿用並在同一份檔案擴充每一種的設定                                                                                                                                                                                       | 新增（見下方「搜過什麼」）                                   |
| 常數       | `TaskStatuses`（`statuses.py`）                                                                                                                                          | 五個狀態的 key 與中英文名稱、標記階段兩個 key 與名稱、「未建立清單」的名稱、`stage_of(status)`；狀態機本身屬 service，這裡只放名稱與狀態到階段的對應                                                                                                                                                                  | 新增                                                         |
| Repository | `TaskRepository`（`repository.py`）                                                                                                                                      | 讀一頁列表與總筆數（同一組條件）、條件式封存、封存失敗後的重讀、查呼叫者在任務的有效角色；回 dataclass，不回 ORM                                                                                                                                                                                                      | 新增                                                         |
| Model      | `Task`、`TaskConfigVersion`、`TaskMembership`（`models/`）                                                                                                               | 三張表的 ORM 對映；欄位以[候選資料表字典](../../../docs/diagrams/architecture/data-table-dictionary.mdx)為準                                                                                                                                                                                                          | 新增                                                         |
| Schema     | `TaskListItem`、`TaskListAccessData`、`TaskOutputTypeCatalogData`、`OutputTypeOption`（回應，繼承 `ResponseModel`）；`TaskListQuery`（service 的輸入，frozen dataclass） | 回應只列 allowlist 欄位；列表的外層是 `PaginatedResponse[TaskListItem]`                                                                                                                                                                                                                                               | 新增；`PaginatedResponse`、`ResponseModel` 沿用              |
| 錯誤       | `TaskDeleteForbiddenError`（`403 TASK_DELETE_FORBIDDEN`）、`TaskNotDraftError`（`409 TASK_NOT_DRAFT`）（`errors.py`）                                                    | 兩種使用者可修正的拒絕；其餘沿用 `NotFoundError`（`404`）、`PermissionDeniedError`（`403 PERMISSION_DENIED`）、`DatabaseUnavailableError`（`503`）                                                                                                                                                                    | 新增兩個；其餘沿用                                           |

**沿用的 `app/core/` 元件**：`get_current_principal`（授權第 1、2 步，帳號當下的狀態與系統角色）、`require_permission` 與 `AccessGrant`（第 3 步，`task.list.view` 是平台層的鍵，兩種系統角色各有一格）、`Authorizer.allows_system_role`（算「新增任務」是否顯示，讀 `task.create` 那一格，格關了回 `false` 而不是拒絕）、`PaginatedResponse`（A3 的七個欄位）、`ok`、`utc_now`、`NotFoundError`、`DatabaseUnavailableError`、`Base`、`UtcDateTime`、`NAMING_CONVENTION`、`get_db`。

**新增共用元件搜過什麼（R1）**：`backend/app` 全部（含 `app/core/`、`app/modules/`、`app/i18n/`）沒有任何輸出類型、任務狀態或標記階段的清單與名稱，也沒有「依請求語言比對顯示文字」的 helper；`app/core/i18n.py` 的 `MessageCatalog` 只管錯誤訊息，目錄檔鍵有同步檢查，把八個輸出類型塞進去會讓「加一種類型」要改兩份語言檔與程式，所以輸出類型名單放在 `task` 模組自己的資料檔。這次的新增元件只有 `task` 模組自己用，沒有放進 `app/core/` 的理由；03-02、03-03 要用時從 `app.modules.task` 的 service 取。

## 分層與類別

Router 只依賴 service 與 `app/core/` 的授權依賴，不碰 repository（契約 `Routers do not use the data layer`）；Model 只畫屬性，表與表的關聯、多重性以字典與 ER 為準。

```mermaid
classDiagram
  direction LR
  class TaskRouter {
    <<router>>
    +list_tasks(request, response, grant AccessGrant, service TaskListService, keyword, output_type, annotation_stage, status, limit, offset) ApiResponse~PaginatedResponse~TaskListItem~~
    +get_task_list_access(request, response, grant AccessGrant, service TaskListService) ApiResponse~TaskListAccessData~
    +get_task_output_type_catalog(request, response, grant AccessGrant, service TaskListService, locale str) ApiResponse~TaskOutputTypeCatalogData~
    +delete_task(task_id UUID, grant AccessGrant, service TaskArchiveService) Response
  }
  class TaskListService {
    <<service listing.py>>
    +__init__(db AsyncSession, *, authorizer Authorizer, catalog OutputTypeCatalog)
    +list_tasks(principal Principal, query TaskListQuery, locale str) PaginatedResponse~TaskListItem~
    +access(role SystemRole) TaskListAccessData
    +output_type_catalog(locale str) TaskOutputTypeCatalogData
  }
  class TaskArchiveService {
    <<service archiving.py>>
    +__init__(db AsyncSession)
    +archive(principal Principal, task_id UUID, now datetime) None
  }
  class KeywordMatch {
    <<value search.py>>
    +pattern str
    +statuses frozenset~str~
    +output_types frozenset~str~
  }
  class OutputTypeCatalog {
    <<config output_types.py>>
    +keys() tuple~str~
    +is_known(key str) bool
    +name(key str, locale str) str
    +options() tuple~OutputTypeOption~
  }
  class TaskStatuses {
    <<constants statuses.py>>
    +STATUSES tuple~TaskStatus~
    +stage_of(status TaskStatus) AnnotationStage | None
    +statuses_in_stage(stage AnnotationStage) frozenset~TaskStatus~
    +status_name(status TaskStatus, locale str) str
    +stage_name(stage AnnotationStage | None, locale str) str
  }
  class TaskRepository {
    <<repository>>
    +page(scope TaskScope, filters TaskFilters, limit int, offset int) TaskPage
    +archive_draft(task_id UUID, actor_id UUID, now datetime, *, leader_user_id UUID | None) bool
    +find_for_archive(task_id UUID) ArchiveTarget | None
    +active_roles(task_id UUID, user_id UUID) frozenset~TaskRole~
  }
  class Task {
    <<model>>
    +id UUID
    +created_by_user_id UUID
    +current_config_version_id UUID
    +name str
    +status str
    +archived_at datetime | None
    +archived_by_user_id UUID | None
    +created_at datetime
    +updated_at datetime
  }
  class TaskConfigVersion {
    <<model>>
    +id UUID
    +task_id UUID
    +version_no int
    +config_payload dict
    +content_digest str
    +created_at datetime
  }
  class TaskMembership {
    <<model>>
    +id UUID
    +task_id UUID
    +user_id UUID
    +task_role str
    +membership_status str
    +last_activity_at datetime | None
    +created_at datetime
    +updated_at datetime
  }
  class TaskListItem {
    <<schema>>
    +id UUID
    +name str
    +output_types list~str~
    +annotation_stage str | None
    +status str
    +updated_at Timestamp
    +can_delete bool
    +can_view_detail bool
  }
  class TaskListAccessData {
    <<schema>>
    +can_create_task bool
  }
  class TaskOutputTypeCatalogData {
    <<schema>>
    +output_types list~OutputTypeOption~
  }
  class TaskDeleteForbiddenError {
    <<error 403>>
  }
  class TaskNotDraftError {
    <<error 409>>
  }
  class AccessGrant {
    <<core>>
  }
  class Authorizer {
    <<core>>
    +allows_system_role(key, role, db) bool
  }
  class PaginatedResponse {
    <<core>>
  }
  TaskRouter --> TaskListService : Depends
  TaskRouter --> TaskArchiveService : Depends
  TaskRouter ..> AccessGrant : require_permission(task.list.view)
  TaskListService --> TaskRepository
  TaskListService --> OutputTypeCatalog
  TaskListService --> TaskStatuses
  TaskListService --> KeywordMatch : build
  TaskListService --> Authorizer : options 讀 task.create
  TaskListService ..> TaskListItem
  TaskListService ..> PaginatedResponse
  TaskArchiveService --> TaskRepository
  TaskArchiveService ..> TaskDeleteForbiddenError
  TaskArchiveService ..> TaskNotDraftError
  TaskRepository --> Task
  TaskRepository --> TaskConfigVersion
  TaskRepository --> TaskMembership
```

職責分層與目錄（`app/modules/task/`）：

| 層         | 檔案                                                               | 說明                                                                                      |
| :--------- | :----------------------------------------------------------------- | :---------------------------------------------------------------------------------------- |
| Router     | `router.py`                                                        | 見上圖                                                                                    |
| Service    | `service/`（套件）                                                 | `listing.py`、`archiving.py`、`search.py`；呼叫端只從 `service/__init__.py` import（B11） |
| Repository | `repository.py`                                                    | 超過 400 行時拆成 `repository/` 套件                                                      |
| Models     | `models/`（套件）                                                  | `tasks.py`、`config_versions.py`、`memberships.py`，由 `models/__init__.py` re-export     |
| Schemas    | `schemas.py`                                                       | 回應與 `TaskListQuery`                                                                    |
| 其他       | `output_types.py`、`output_types.json`、`statuses.py`、`errors.py` | 設定、常數與錯誤                                                                          |

## 關鍵情境

每張圖的標題是規格 03-01 驗收標準的名稱，圖止於 Router 回傳回應。四個端點的授權依賴都是 `require_permission(task.list.view)`，圖中以 `Perm` 表示；`Authz` 是它背後的 `Authorizer`。S45「成員資格失效後看不到那個任務」與 S63「封存後不再出現」共用 S01 的篩選條件（只認有效成員、排除已封存），S52「沒有權限時停在列表」由 S01 回應裡的每列 `canViewDetail` 承接，不另畫圖。

### Scenario: 平台成員只看到自己參與的任務

```mermaid
sequenceDiagram
  participant Client
  participant Auth as get_current_principal
  participant Perm as require_permission(task.list.view)
  participant Router as TaskRouter
  participant Service as TaskListService
  participant Repo as TaskRepository
  participant DB

  Client->>Auth: GET /api/v1/tasks?limit=20&offset=0（cookie）
  alt 沒有有效登入狀態或帳號已停用
    Auth-->>Client: 401
  else 登入有效
    Auth->>Perm: Principal（role=user，取自資料庫）
    Perm->>DB: 讀矩陣版本與 user 的 task.list.view 格（只讀，不快取）
    alt 格缺漏、關閉或版本列缺漏
      Perm-->>Client: 403 PERMISSION_DENIED
    else 格開啟
      Perm->>Router: AccessGrant
      Router->>Service: list_tasks(grant.principal, TaskListQuery, locale)
      Service->>Repo: page(scope=只含有效成員的任務, filters, limit, offset)
      Repo->>DB: count(*) 與一頁（archived_at IS NULL、EXISTS 有效成員、依 updated_at DESC, id DESC）
      DB-->>Repo: 筆數與列（輸出類型只取 config_payload 的 outputs）
      Repo-->>Service: TaskPage
      Service->>Service: 轉成 allowlist 欄位：標記階段由狀態推出、canDelete = 草稿且為有效專案負責人、canViewDetail = 有效專案負責人或審核員
      Service-->>Router: PaginatedResponse~TaskListItem~
      Router-->>Client: 200 envelope，Cache-Control private, no-store
    end
  end
```

### Scenario: 系統管理員看到所有任務

```mermaid
sequenceDiagram
  participant Client
  participant Auth as get_current_principal
  participant Perm as require_permission(task.list.view)
  participant Router as TaskRouter
  participant Service as TaskListService
  participant Repo as TaskRepository
  participant DB

  Client->>Auth: GET /api/v1/tasks（cookie）
  Auth->>Perm: Principal（role=super_admin）
  Perm->>DB: 讀 super_admin 的 task.list.view 格（不因身分豁免）
  alt 格關閉或缺漏
    Perm-->>Client: 403 PERMISSION_DENIED，沒有取得任何任務
  else 格開啟
    Perm->>Router: AccessGrant
    Router->>Service: list_tasks(principal, query, locale)
    Service->>Repo: page(scope=全部未封存, filters, limit, offset)
    Repo->>DB: count(*) 與一頁（archived_at IS NULL，不加成員條件）
    DB-->>Repo: 筆數與列，另帶這位管理員在各任務的有效角色旗標
    Service->>Service: canDelete = 草稿（不看任務角色）、canViewDetail = 有效專案負責人或審核員
    Router-->>Client: 200 envelope（沒有「我的任務／全平台」參數）
  end
```

### Scenario: 那一格關掉就進不來

S05「那一格缺列也進不來」、S06「系統管理員的全平台範圍也要過那一格」是同一條路徑：列表、新增任務入口、輸出類型名單與刪除四個端點的每一次呼叫都重新讀矩陣，格一關，下一個請求就在第 3 步被擋下，service 與 repository 都不會執行。

```mermaid
sequenceDiagram
  participant Client
  participant Auth as get_current_principal
  participant Perm as require_permission(task.list.view)
  participant Router as TaskRouter
  participant DB

  Client->>Auth: GET /tasks、GET /task-list-access、GET /task-output-type-catalog 或 DELETE /tasks/{taskId}
  Auth->>Perm: Principal（平台成員或系統管理員）
  Perm->>DB: 讀該角色的 task.list.view 格
  alt 格缺列、版本列缺漏或值為關閉
    Perm-->>Client: 403 PERMISSION_DENIED（沒有 params，不分原因）
    Note over Router,DB: Router、Service、Repository 都沒有執行；刪除請求也不會封存任何任務
  else 格開啟
    Perm->>Router: AccessGrant，往下走各自的情境
  end
```

### Scenario: 網址帶範圍參數不改變範圍

```mermaid
sequenceDiagram
  participant Client
  participant Router as TaskRouter
  participant Service as TaskListService

  Client->>Router: GET /api/v1/tasks?userId=別人&scope=all（已通過授權）
  Note over Router: query 參數逐一宣告，沒宣告的 userId、scope 被忽略
  Router->>Service: list_tasks(grant.principal, query, locale)
  Note over Service: 範圍只看 principal.role 與 principal.user_id，不讀任何參數
  Router-->>Client: 200，仍是呼叫者自己的範圍
```

### Scenario: 切換語言後用新語言的字搜尋

S08「關鍵字部分符合」、S09「用畫面上的狀態文字搜尋」、S48「搜尋只比對目前語言」、S49「搜尋不比對更新時間」、S72「搜尋不跨欄湊字」走同一條路徑。語言取自 `Accept-Language`，由 Router 解析後以參數交給 service（service 不讀標頭）；依 clarification 待決問題第 3 條，暫採讀法 A：任務只有一個 `name`，名稱以關鍵字做部分比對，S48 以狀態、標記階段、輸出類型三種有顯示文字的欄位驗證。

```mermaid
sequenceDiagram
  participant Client
  participant Perm as require_permission(task.list.view)
  participant Router as TaskRouter
  participant Service as TaskListService
  participant Search as build_keyword_match
  participant Repo as TaskRepository
  participant DB

  Client->>Perm: GET /api/v1/tasks?keyword=Draft（Accept-Language: en）
  Perm->>Router: AccessGrant
  Router->>Router: locale = 該請求已解析的語言（zh-TW 或 en）
  Router->>Service: list_tasks(principal, query(keyword), locale)
  Service->>Search: build_keyword_match(keyword, locale, catalog)
  Note over Search: 去頭尾空白；空字串回 None（等於沒有關鍵字）<br/>小寫後逐欄比對：狀態、標記階段、輸出類型各自的內部值與目前語言的顯示文字<br/>每一欄只比自己的文字，不把兩欄接起來
  Search-->>Service: KeywordMatch（名稱用的 LIKE 樣式；命中的狀態集合；命中的輸出類型集合）
  Service->>Repo: page(scope, filters(keyword=KeywordMatch), limit, offset)
  Repo->>DB: WHERE lower(name) LIKE 樣式 ESCAPE OR status IN 命中集合 OR outputs 文字含任一命中 key
  Note over Repo,DB: 樣式的 %、_、\ 先跳脫；全部以參數綁定；不比對 updated_at
  DB-->>Repo: 筆數與列
  Router-->>Client: 200 envelope（語言一換，前端以新語言重新請求，總筆數可能改變）
```

### Scenario: 複合任務出現在多個篩選結果

```mermaid
sequenceDiagram
  participant Client
  participant Router as TaskRouter
  participant Service as TaskListService
  participant Repo as TaskRepository
  participant DB

  Client->>Router: GET /api/v1/tasks?outputType=entity_recognition（已通過授權）
  Router->>Router: 依賴以 OutputTypeCatalog 驗證 outputType
  alt outputType 不在輸出類型清單
    Router-->>Client: 422（欄位驗證，不當成空結果）
  else 清單內的 key
    Router->>Service: list_tasks(principal, query, locale)
    Service->>Repo: page(scope, filters(output_type=key), limit, offset)
    Repo->>DB: JOIN 當前設定版本，WHERE outputs 陣列文字含 "key"（每個任務一列，不因多種輸出類型重複）
    DB-->>Repo: 含該 key 的任務，不論它還有哪些其他輸出類型
    Repo-->>Service: TaskPage
    Service->>Service: outputTypes 依設定的順序原樣帶出，不合併、不只取第一種
    Router-->>Client: 200 envelope（同一任務在三種輸出類型的篩選結果裡都出現）
  end
```

標記階段與狀態兩個篩選走同一條路：Router 以列舉型別驗證值（不認得回 `422`）；標記階段在 `task_run` 落地之前轉成狀態集合（依 clarification 待決問題第 1 條，暫採讀法 A），兩個篩選同時有值時取交集，結果可能為空。

### Scenario: 換頁保留篩選條件

S16「預設依更新時間由新到舊」、S20「網址上的頁次無效」、S11、S15 的後端部分都在這裡：排序固定 `updated_at DESC, id DESC`，`id` 是唯一尾鍵，翻頁不重複、不漏列。

```mermaid
sequenceDiagram
  participant Client
  participant Router as TaskRouter
  participant Service as TaskListService
  participant Repo as TaskRepository
  participant DB

  Client->>Router: GET /api/v1/tasks?status=draft&limit=20&offset=20（已通過授權）
  alt limit 不在 1 到 100、offset 小於 0
    Router-->>Client: 422
  else 參數合法
    Router->>Service: list_tasks(principal, query, locale)
    Service->>Repo: page(scope, filters(status=draft), 20, 20)
    Repo->>DB: count(*)；SELECT ... ORDER BY updated_at DESC, id DESC LIMIT 20 OFFSET 20
    DB-->>Repo: total 與列
    alt offset 大於等於 total
      Repo-->>Service: 空列（不是 404）
    end
    Service-->>Router: PaginatedResponse（items、total、limit、offset，hasMore、totalPages、nextOffset 由前四者推導）
    Router-->>Client: 200 envelope（狀態篩選仍套用；超出範圍時 items 為空，前端自己停在最後一頁）
  end
```

### Scenario: 列表載入失敗

```mermaid
sequenceDiagram
  participant Client
  participant Router as TaskRouter
  participant Service as TaskListService
  participant Repo as TaskRepository
  participant DB

  Client->>Router: GET /api/v1/tasks（已通過授權）
  Router->>Service: list_tasks(principal, query, locale)
  Service->>Repo: page(...)
  Repo->>DB: SELECT
  alt 資料庫連不上或逾時
    DB--xRepo: 連線錯誤
    Router-->>Client: 503 DATABASE_UNAVAILABLE 外層（由共用錯誤處理轉出）
  else 其他未預期錯誤
    Router-->>Client: 500 INTERNAL_ERROR 外層，不含堆疊或內部識別碼
  end
  Note over Client,Router: 失敗一律是錯誤外層，絕不回 200 與空 items，前端才分得出「載入失敗」與「尚無任務」
```

### Scenario: 沒有建立任務權限時不顯示新增

S33「尚無任務時只有一顆新增」與 S74 靠同一個布林：`canCreateTask`。它只回呼叫者自己的那一格，格關閉或缺漏是 `false`，不是拒絕。

```mermaid
sequenceDiagram
  participant Client
  participant Perm as require_permission(task.list.view)
  participant Router as TaskRouter
  participant Service as TaskListService
  participant Authz as Authorizer
  participant DB

  Client->>Perm: GET /api/v1/task-list-access
  Perm->>Router: AccessGrant（task.list.view 已通過）
  Router->>Service: access(grant.principal.role)
  Service->>Authz: allows_system_role(task.create, role, db)
  Authz->>DB: 讀 task.create 的格（只讀）
  Authz-->>Service: true 或 false
  Service-->>Router: TaskListAccessData(canCreateTask)
  Router-->>Client: 200 envelope，Cache-Control private, no-store（task.list.view 關閉時在 Perm 就是 403）
```

### Scenario: 刪除草稿任務

以專案負責人為例。封存是一個條件式 `UPDATE`，「草稿」「未封存」「呼叫者是有效專案負責人」都寫在 `WHERE` 裡，所以判斷與寫入在同一個語句內完成，不會有「檢查通過之後狀態才被推進」的空檔。

```mermaid
sequenceDiagram
  participant Client
  participant Perm as require_permission(task.list.view)
  participant Router as TaskRouter
  participant Service as TaskArchiveService
  participant Repo as TaskRepository
  participant DB

  Client->>Perm: DELETE /api/v1/tasks/{taskId}（cookie、CSRF）
  Perm->>Router: AccessGrant（矩陣格開啟）
  Router->>Router: now = utc_now()
  Router->>Service: archive(grant.principal, task_id, now)
  Note over Service: principal.role 是 user：leader_user_id = principal.user_id
  Service->>Repo: archive_draft(task_id, actor, now, leader_user_id)
  Repo->>DB: UPDATE task SET archived_at, archived_by_user_id, updated_at WHERE id AND status = draft AND archived_at IS NULL AND EXISTS 有效專案負責人
  DB-->>Repo: 影響 1 列
  Service->>DB: commit
  Router-->>Client: 204（沒有 body；任務資料保留，不真的刪除）
```

### Scenario: 系統管理員刪除自己進不去的草稿任務

```mermaid
sequenceDiagram
  participant Client
  participant Perm as require_permission(task.list.view)
  participant Router as TaskRouter
  participant Service as TaskArchiveService
  participant Repo as TaskRepository
  participant DB

  Client->>Perm: DELETE /api/v1/tasks/{taskId}
  Perm->>Router: AccessGrant（super_admin 的格開啟）
  Router->>Service: archive(principal, task_id, now)
  Note over Service: principal.role 是 super_admin：leader_user_id = None，不查任務角色
  Service->>Repo: archive_draft(task_id, actor, now, leader_user_id=None)
  Repo->>DB: UPDATE ... WHERE id AND status = draft AND archived_at IS NULL
  DB-->>Repo: 影響 1 列
  Service->>DB: commit
  Router-->>Client: 204（他在該任務沒有任務角色，詳情仍進不去，不受影響）
```

### Scenario: 刪除前權限失效時先顯示無權限

「無權限」先於「狀態不允許」：呼叫者已不是專案負責人、任務同時也不是草稿時，回 `403`，不回 `409`。

```mermaid
sequenceDiagram
  participant Client
  participant Perm as require_permission(task.list.view)
  participant Router as TaskRouter
  participant Service as TaskArchiveService
  participant Repo as TaskRepository
  participant DB

  Client->>Perm: DELETE /api/v1/tasks/{taskId}
  Perm->>Router: AccessGrant
  Router->>Service: archive(principal, task_id, now)
  Service->>Repo: archive_draft(..., leader_user_id)
  Repo->>DB: 條件式 UPDATE
  DB-->>Repo: 影響 0 列
  Service->>Repo: find_for_archive(task_id)
  Repo->>DB: 重讀任務
  alt 任務不存在或已封存
    Router-->>Client: 404 NOT_FOUND
  else 任務存在
    Service->>Repo: active_roles(task_id, user_id)
    alt 呼叫者在該任務沒有任何有效角色
      Note over Service,Client: 見待決點 E1：404 NOT_FOUND 或 403 TASK_DELETE_FORBIDDEN
    else 有有效角色但不是專案負責人（含負責人資格剛被移除而仍是其他角色）
      Router-->>Client: 403 TASK_DELETE_FORBIDDEN（任務不變，不論它此刻是不是草稿）
    end
  end
```

### Scenario: 不是草稿時刪除被擋下

```mermaid
sequenceDiagram
  participant Client
  participant Perm as require_permission(task.list.view)
  participant Router as TaskRouter
  participant Service as TaskArchiveService
  participant Repo as TaskRepository
  participant DB

  Client->>Perm: DELETE /api/v1/tasks/{taskId}（任務在確認視窗開著時被推進到試標中）
  Perm->>Router: AccessGrant
  Router->>Service: archive(principal, task_id, now)
  Service->>Repo: archive_draft(..., leader_user_id)
  Repo->>DB: 條件式 UPDATE
  DB-->>Repo: 影響 0 列（status 已不是 draft）
  Service->>Repo: find_for_archive(task_id) 與 active_roles(task_id, user_id)
  Note over Service: 任務存在、未封存，呼叫者仍是有效專案負責人（系統管理員則不查角色）
  Router-->>Client: 409 TASK_NOT_DRAFT，任務維持試標中、不寫任何東西
```

### Scenario: 刪除送出之後失敗

```mermaid
sequenceDiagram
  participant Client
  participant Router as TaskRouter
  participant Service as TaskArchiveService
  participant Repo as TaskRepository
  participant DB

  Client->>Router: DELETE /api/v1/tasks/{taskId}（已通過授權）
  Router->>Service: archive(principal, task_id, now)
  Service->>Repo: archive_draft(...)
  Repo->>DB: UPDATE
  alt 資料庫連不上、逾時或 commit 失敗
    DB--xService: 錯誤
    Service->>DB: rollback（封存只有這一個語句，沒有部分寫入）
    Router-->>Client: 503 或 500 錯誤外層；任務仍未封存，仍在列表上
  end
  Note over Client,Router: 前端把這類回應（含連不上後端）顯示成「刪除未完成，任務仍在列表上，請重試」；重試是同一個冪等的條件式 UPDATE
```

## 授權檢查點與欄位遮蔽

授權依 [security-agent-rules S3](../../../docs/development/rules/security-agent-rules.mdx#s3-授權的四段順序) 的四段順序，權限不超出 PRD §權限矩陣（平台成員「03 任務列表」`R (o)`、系統管理員 `R`；「03 新增任務」；專案負責人「03 刪除草稿任務」，系統管理員刪草稿走矩陣之外的硬邊界）。每個請求都重新判定，沒有任何快取。

| 步驟                      | `listTasks`                                                                                                                                               | `getTaskListAccess`                                               | `deleteTask`                                                                                                                                                                                       |
| :------------------------ | :-------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 登入者與帳號狀態        | `get_current_principal`：cookie、帳號啟用、角色取自資料庫（`role` claim 不算數）                                                                          | 同左                                                              | 同左；寫入端點另過 CSRF 驗證                                                                                                                                                                       |
| 2 系統角色與任務成員身分  | 平台層操作，不宣告 `task_id_param`，所以不走 2b；成員身分不是閘門，而是篩選條件：服務層以 `principal.role` 決定「全部未封存」或「只含自己的有效成員資格」 | 同左，不查成員身分                                                | 路徑的 `taskId` 不放進 `require_permission`（任務層的鍵 `task.delete` 尚未啟用，宣告它會一律 `403`）；成員身分在第 4 步以條件式 `UPDATE` 與重讀判定                                                |
| 3 permission key 與矩陣格 | `task.list.view`，平台層，只看呼叫者系統角色那一格，缺列、版本列缺漏、關閉都是 `403 PERMISSION_DENIED`                                                    | 同左；`canCreateTask` 另讀 `task.create` 那一格，不拒絕、只回布林 | `task.list.view`（刪除也是「向平台存」的操作，格被關掉時擋下，任務不會被封存）；不使用 `task.delete`（依 clarification 待決問題第 4 條，暫採讀法 A）                                               |
| 4 附加條件                | 範圍：只由 `principal` 決定，query 參數不參與；每列 `canDelete`、`canViewDetail` 是呼叫者自己的權限布林                                                   | 無                                                                | 判定順序固定為：任務不存在或已封存（`404`）→ 非系統管理員且不是有效專案負責人（`403 TASK_DELETE_FORBIDDEN`）→ 狀態不是草稿（`409 TASK_NOT_DRAFT`）；系統管理員跳過角色那一步，不看他有沒有任務角色 |

**欄位遮蔽與答案隔離**：回應以 `TaskListItem` allowlist，只有 `id`、`name`、`outputTypes`、`annotationStage`、`status`、`updatedAt`、`canDelete`、`canViewDetail`；沒有建立者、成員名單、成員角色、封存人與封存時間、設定內容。repository 回 dataclass，不回 ORM；輸出類型只取 `config_payload` 的 `outputs` 路徑，整份設定快照不載入。這一頁沒有依角色遮蔽的欄位，所有角色的欄位集合相同；兩個每列布林只描述呼叫者自己的權限，不描述別人。標記員、審核員能到達的這些端點，回應與資料來源都不含標記結果、標準答案或測試集辨識資訊（`task` 模組這次沒有任何一張表存答案，也不讀 `dataset_item_private`），符合 Hard Rule 6。

**任務類型由設定驅動（Hard Rule 5）**：程式裡沒有「單一標籤」「實體辨識」這類分支；輸出類型的名單、順序與名稱只來自 `output_types.json`，列表、篩選與搜尋都從 `OutputTypeCatalog` 讀。依 clarification 待決問題第 2 條，暫採讀法 A。

## 狀態

任務五個狀態與封存標記。這一頁只實作「草稿封存」這一條邊；其餘轉移屬 03-02、03-03 與 04，不在本 change。封存是 `archived_at` 與 `archived_by_user_id` 的旗標，不是第六個狀態，任何狀態的任務都可以帶這個旗標，但這次只有草稿能被設上。

```mermaid
stateDiagram-v2
  [*] --> draft : 建立任務（03-02）
  draft --> dry_run_in_progress
  dry_run_in_progress --> waiting_iaa_confirmation
  waiting_iaa_confirmation --> official_run_in_progress
  waiting_iaa_confirmation --> draft : 退回草稿
  waiting_iaa_confirmation --> dry_run_in_progress : 再開一輪試標
  official_run_in_progress --> completed
  draft --> archived : deleteTask（本 change）
  archived --> [*] : 列表與詳情都不再顯示，資料保留
```

標記階段由狀態推出（依 clarification 待決問題第 1 條，暫採讀法 A，`task_run` 尚未落地）：`draft` 沒有階段，顯示「未建立清單」；`dry_run_in_progress`、`waiting_iaa_confirmation` 是 `dry_run`；`official_run_in_progress`、`completed` 是 `official_run`。對應函式 `stage_of(status)` 只放在 `statuses.py`，`task_run` 落地後改成讀 `run_type`，兩種算法在五個狀態的合法轉移下同值。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`

| 節                                      | 異動               | 摘要                                                                                                                                                  |
| :-------------------------------------- | :----------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------- |
| §預定模組與資料表歸屬                   | 改 `task` 列的現況 | 03-01 規劃中，先落地 3 張表（`task` 分批），其餘表未實作                                                                                              |
| §task（新增一節，置於 §dashboard 之後） | 新增               | 分層表、Class 圖、列表與刪除兩個主要 Sequence 圖、模組掛載（`tags=["task"]`、`OPENAPI_TAGS` 在 `dashboard` 與 `admin` 之間）、`ignore_imports` 無新增 |
| §決策紀錄                               | 新增一列           | 規劃，待實作後依程式校正                                                                                                                              |

`app/core/` 的基礎建設沒有異動，§後端基礎建設不改。`error-codes.mdx` 與 `endpoint-authorization.mdx` 隨 `api-contract.md` 由後續步驟更新，這一步不改。

## 資料模型異動

- 字典：`docs/diagrams/architecture/data-table-dictionary.mdx`
- ER：`docs/diagrams/architecture/database-schema.er.json`
- 檢查：`pnpm check:er` 通過（字典與 ER 已同步，沒有新表、新欄；見下表）

依 clarification 待決問題第 1 條，暫採讀法 A：只落地列表與刪除用得到的最小集合，其餘由 03-02、03-03 的 change 補。字典與 ER 的欄位表仍是整張表的目標形狀，沒有刪欄；落地範圍寫在 `task` 的說明與下表。

| 表                    | 異動               | 欄位／索引                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | 波及的表（依字典 FK 與被參照）                                                                                                                     | Alembic migration 可逆                                                                                                                                                                                                                            | SQLite 與 PostgreSQL 的差異                                                                                                                                                                                                                                                                                                                                  |
| :-------------------- | :----------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `task`                | 新增，分批落地九欄 | `id`、`created_by_user_id`、`current_config_version_id`、`name`、`status`、`archived_at`、`archived_by_user_id`、`created_at`、`updated_at`；`name` 長度 ≤ 100、不唯一；`status` CHECK 限五值（`draft`、`dry_run_in_progress`、`waiting_iaa_confirmation`、`official_run_in_progress`、`completed`）；`archived_at` 與 `archived_by_user_id` 的 CHECK（同時為空或同時非空）；延後複合 FK `(id, current_config_version_id)` → `task_config_version(task_id, id)`；索引 `ix_task_updated_at_id (updated_at, id)`；未落地的欄位見字典（`dataset_version_id` 等八欄，隨 `dataset_version`、`task_guideline_version`、`task_run_cycle` 與抽樣設定落地時以 `ADD COLUMN` 補上） | `users`（`created_by_user_id`、`archived_by_user_id` 兩條 FK，RESTRICT；`users` 被參照的表增加）；`task_config_version`、`task_membership`（子表） | 可還原結構：`downgrade` 先 `drop` `task_membership`，再解開 `task` 與 `task_config_version` 的循環 FK 後 `drop` 兩張表；還原會丟資料，這個階段除測試種子外沒有資料（沒有正式的建立任務入口）；已部署的 revision 不再修改，補欄位另開新的 revision | 兩邊都用 `Uuid`（PostgreSQL 原生 `uuid`、SQLite 存字串）與 `UtcDateTime`；延後複合 FK 在 PostgreSQL 是 `DEFERRABLE INITIALLY DEFERRED`，SQLite 也支援但必須開 `foreign_keys`（`app.core.db` 已開）；SQLite 不能事後 `ADD CONSTRAINT`，所以 FK 與 CHECK 都在 `CREATE TABLE` 內宣告，日後補欄位用 batch 模式；CHECK 與約束名稱走 `NAMING_CONVENTION`，兩邊同名 |
| `task_config_version` | 新增，整張         | 六欄照字典；`UNIQUE (task_id, version_no)`；`UNIQUE (task_id, id)`（複合 FK 的父鍵）；`config_payload` 用通用 `JSON` 型別；`outputs[]` 的每一項是輸出類型清單的 key                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | `task`（`task_id` FK，RESTRICT）                                                                                                                   | 同上，依序 `drop`                                                                                                                                                                                                                                 | PostgreSQL 欄型是 `json`（字典用 `json`，不是 `jsonb`），SQLite 存 JSON 文字；列表以 `config_payload` 的 `outputs` 取值，兩邊取值語法不同，由 SQLAlchemy 的 JSON 索引運算子轉譯，仍須雙資料庫整合測試驗證；`content_digest` 是 `char(64)`                                                                                                                    |
| `task_membership`     | 新增，整張         | 八欄照字典；`UNIQUE (task_id, user_id, task_role)`；CHECK 限 `task_role` 三值與 `membership_status` 三值；索引 `ix_task_membership_user_status (user_id, membership_status)`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | `task`（FK，RESTRICT）、`users`（FK，RESTRICT）                                                                                                    | 可還原，最先 `drop`                                                                                                                                                                                                                               | 無特別差異；「`task_role` 加入後唯讀」只在應用層擋，不用觸發器（SQLite 與 PostgreSQL 的觸發器語法不同，這次沒有任何更新角色的程式路徑）                                                                                                                                                                                                                      |

字典另外改了五處文字、沒有改欄位集合：`task.status` 的五個 key、`task.updated_at` 的索引定義、`task_membership.user_id` 的索引、`config_payload.outputs[]` 的項目是輸出類型清單的 key、標記階段在 `task_run` 落地前由 `status` 推出；ER 同步，另在 `task` 的說明加分批落地一段。落地後由 `dba` 在 `task` 標題下一行加 `**已落地**：Alembic revision ...`，同一行寫明目前落地的九欄；`pnpm check:er` 比對 revision 存在且字典與 ER 一致。

migration 與種子的分工：schema 只由 Alembic 管理；沒有正式的建立任務入口，驗收資料靠測試專用的種子（單元與整合測試用 `backend/tests/factories/tasks.py` 以 ORM 寫入，e2e 比照 `e2e/shared/account_db.py` 的做法新增 `e2e/shared/task_db.py`），兩者都不放進 `app/`，種子也不隨 migration 寫入正式資料。

## 給使用者的介面說明

本次無共用元件異動：沒有新增或修改 `backend/app/core/` 下的任何檔案。`task` 模組內的 `OutputTypeCatalog` 與 `build_keyword_match` 只有本模組使用；03-02 沿用 `OutputTypeCatalog` 時另在該 change 說明。

## 技術待決問題與風險

| #   | 問題                                                                                                                                                                                                                                                                                                                                                                   | 處理方式                                                                                      |
| :-- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------- |
| T1  | **交易邊界**：列表與兩個讀取端點只讀，不 commit；`deleteTask` 由 `TaskArchiveService` 擁有交易，單一條件式 `UPDATE` 加 `commit`，失敗 `rollback`；API 用 async session，這次沒有 worker 與 Celery，不涉及同步 session                                                                                                                                                  | 照 B4                                                                                         |
| T2  | **JSON 取值的雙資料庫可攜性**：輸出類型篩選與搜尋要判斷 `config_payload` 的 `outputs` 陣列是否含某個 key。採「取出 `outputs` 子樹、轉成文字、比對 `"key"`」，key 只含小寫字母與底線，加引號後不會誤中別的 key，且完全沒有方言分支；SQLite 的 `JSON_QUOTE(JSON_EXTRACT(...))` 與 PostgreSQL 的 `json -> 'outputs'` 轉文字格式不同，比對字串只含引號與 key，不受空白影響 | 實作時以兩資料庫的整合測試確認；若 SQLAlchemy 在任一邊產生不同的子樹文字，才回頭討論方言分支  |
| T3  | **效能**：名稱與輸出類型的 `LIKE '%x%'` 用不到索引，總筆數另需一次 `count`；`OFFSET` 越大越慢。Lite 與目前規模（每人只看自己的任務、管理員看全部）可接受；成員可見範圍由 `ix_task_membership_user_status` 與 `UNIQUE (task_id, user_id, task_role)` 支撐                                                                                                               | 不預先優化；出現實際瓶頸再另開 issue                                                          |
| T4  | **大小寫比對的兩資料庫差異**：用 `lower(name) LIKE lower(樣式)` 取代 `ILIKE`，讓兩邊走同一段程式；PostgreSQL 的 `lower()` 認得 Unicode，SQLite 只轉 ASCII，所以非 ASCII 的大小寫（例如帶重音的拉丁字母）在 SQLite 上不會被忽略。規格的例子是中文與英文字母                                                                                                             | 接受；寫進測試的已知差異                                                                      |
| T5  | **語言取自 `Accept-Language`**：列表結果隨語言改變，前端已用同一個標頭送介面語言（A6、A8）；回應不給快取（`private, no-store`），並加 `Vary: Accept-Language`                                                                                                                                                                                                          | 若 clarification 要求明確的語言參數，只改 Router 與 query，service 的簽章不變                 |
| T6  | **`app.state.task_membership_reader` 這次不組裝**：沒有任何端點掛任務層的鍵，不需要它；03-03 第一個任務層端點出現時由該 change 補上，實作 `TaskMembershipReader.active_roles`（可直接用 `TaskRepository` 的有效角色查詢）                                                                                                                                              | 見 [§新增業務模組的檢查清單](../../../docs/diagrams/architecture/backend-modules.mdx)         |
| T7  | **後補欄位的遷移**：`task` 的八個欄位日後以 `ADD COLUMN` 補上，其中有 `NOT NULL` 無預設值者，在已有種子列的環境會失敗                                                                                                                                                                                                                                                  | 由補欄位的 change 決定（先補成可空、回填後再改 `NOT NULL`，或要求空表）；本 change 不預先決定 |
| T8  | **接線**：`app/main.py` 的 `_mount_modules` 加 `include_router(task_router, tags=["task"])`；`OPENAPI_TAGS` 在 `dashboard` 與 `admin` 之間加 `task`，並更新 `tests/unit/test_openapi_tags.py` 與 `backend/openapi.json`；`Module layers` 與 `independence` 契約不用改                                                                                                  | 照 §新增業務模組的檢查清單                                                                    |

## 依賴 clarification 的設計點

「暫採」都是 `system-analysis.md` 建議的讀法 A，由主 session 在 clarification 一次處理。標「衝突」的是兩種讀法都與規格或規則字面有出入，這裡不自己挑，並列出兩邊對設計的影響。

| 待決問題                               | 暫採讀法                                                                                              | 設計裡依賴它的地方                                                                                                  | 若改採另一種讀法的差異                                                                                                                                                                                               |
| :------------------------------------- | :---------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 落地多少任務資料                     | A：`task` 九欄、`task_config_version`、`task_membership` 整張；標記階段由 `status` 推出；測試專用種子 | 資料模型異動整節；`stage_of`；`tests/factories/tasks.py` 與 `e2e/shared/task_db.py`；T7                             | 讀法 B（整個任務組一次落地）：多出約 22 張表與 `dataset_version`、`task_run` 等前置依賴，`stage_of` 改讀 `task_run.run_type`，本 change 的規模大幅增加                                                               |
| 2 輸出類型由什麼提供                   | A：`output_types.json` 加 `OutputTypeCatalog`，由設定驅動                                             | 元件清單、`getTaskListAccess`、輸出類型篩選與搜尋                                                                   | 讀法 B（先寫死八個值）：違反 Hard Rule 5 的字面，`OutputTypeCatalog` 改成常數，03-02 再改                                                                                                                            |
| 3 任務有沒有中英兩個名稱               | A：只有一個 `name`                                                                                    | 搜尋只比對 `name` 與三種分類欄位的顯示文字；`TaskListItem.name` 單一欄位                                            | 讀法 B：`task` 加名稱欄（`name_zh`、`name_en` 之類）、搜尋與回應依語言取值、牽動字典、03-02、03-03                                                                                                                   |
| 4 「刪除草稿任務」那一格關掉要不要收窄 | A：不使用 `task.delete`，刪除只看系統角色或有效專案負責人加草稿                                       | 授權表第 3、4 步；`deleteTask` 只掛 `task.list.view`                                                                | 讀法 B：需要把 `task.delete` 改為啟用、`deleteTask` 宣告 `task_id_param` 並改走任務層授權（第 2b 步會先於矩陣，非成員回 `404`），系統管理員的硬邊界要另外處理，`app.state.task_membership_reader` 要在本 change 組裝 |
| 5 停用的成員看不看得到任務             | A：停用與移除都看不到，只認 `membership_status = 'active'`                                            | 可見範圍的成員條件，集中在 repository 的一個常數                                                                    | 讀法 B：常數改成 `active`、`disabled`；有效角色旗標的條件同步改                                                                                                                                                      |
| 6 「看不了詳情」的判準                 | A：只看任務角色（專案負責人、審核員可以）                                                             | `canViewDetail` 由有效角色旗標算出，不查矩陣                                                                        | 讀法 B：還要查 `task.detail.view` 的任務層格，需要新增 `Authorizer.allows_task_role`（`app/core/`，要補「給使用者的介面說明」），每列旗標多一次矩陣讀取                                                              |
| 11 查詢條件的名稱                      | A：沿用原型的名稱，頁次換成偏移量由前端算                                                             | 暫定 query 為 `keyword`、`outputType`、`annotationStage`、`status`、`limit`、`offset`（camelCase，A2）              | 讀法 B：名稱由規格先訂，後端只改 Router 的參數宣告                                                                                                                                                                   |
| 13 刪除要不要寫稽核                    | A：不寫，只記任務上的封存人與時間                                                                     | `TaskArchiveService.archive` 只有一個 `UPDATE`                                                                      | 讀法 B：`core/audit_registry.py` 的 `AUDIT_ACTIONS` 登錄一筆 `task.archived`（摘要欄位逐一標 `pii`，不放答案或測試集資訊），`archive_draft` 與 `AuditRecorder.record` 同一個交易，`AuditEntryError` 不接住           |
| 7、8、9、10、12、14                    | A                                                                                                     | 這些是前端行為（頁籤同一性、側欄、說明位置、目的頁、日期格式）或驗收歸屬；後端只回 UTC 時間戳，格式與時區由前端處理 | 無後端設計差異；14 影響 `acceptance.md` 與 ledger，不影響本設計                                                                                                                                                      |

不在那 14 條裡、設計時另外發現的設計點：

| #   | 設計點                                                                                                                                                                                                                                                                     | 暫採                                                                                                               | 另一種與差異                                                                                                                                                                                            |
| :-- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| E1  | **衝突**：刪除時，呼叫者既不是系統管理員、在該任務也沒有任何有效角色（例如成員資格剛被移除），回 `404` 還是 `403`。規格 03-01 S61 要「無權限刪除任務」；api-contract 的規則是看不到的資源回 `404`，不用 `403` 洩漏它存在（`openspec/config.yaml` 的 `rules.api-contract`） | 兩種都寫出來：圖裡的分支保留為「404 或 403」，由 clarification 決定                                                | 回 `404 NOT_FOUND`：前端要把刪除的 `404` 也顯示成「無權限刪除任務」才符合 S61 的字面；回 `403 TASK_DELETE_FORBIDDEN`：與 S61 一致，但讓剛被移除的成員得知任務仍存在（他剛才才看得到這個任務，洩漏有限） |
| E2  | **衝突**：規格 03-01 §排序與分頁要「點頁碼直接跳到第三頁」，需要前端算 `offset = (頁次 - 1) × limit`；[A3](../../../docs/development/rules/api-agent-rules.mdx#a3-分頁) 的禁止欄位寫「讓前端自己算下一頁的 offset」                                                        | 後端照 A3 只收 `limit`、`offset`，回 `nextOffset`；跳頁的偏移量算法留給前端與 clarification                        | 若維護者認定頁碼跳轉是 A3 的例外，維持現狀；若不是，需要在契約加 `page` 參數或回每一頁的偏移量（改動 `PaginatedResponse` 的七個欄位，是跨端點的共用契約，不在本 change 單獨改）                         |
| E3  | 搜尋要不要比對標記階段欄的顯示值「未建立清單」                                                                                                                                                                                                                             | 要：該欄是列表上看得到的文字，草稿任務可由「未建立」「No List」搜到，內部的值（`dry_run`、`official_run`）也一起比 | 不比：`build_keyword_match` 少一個分支，草稿只能用狀態文字搜到                                                                                                                                          |
| E4  | 以 `Accept-Language` 決定搜尋比對的語言，而非明確的 query 參數                                                                                                                                                                                                             | 見 T5                                                                                                              | 明確參數：回應可快取、較好測；與前端「語言取自 A6 的 HTTP 邊界」的做法不同                                                                                                                              |
| E5  | 刪除用 `DELETE` 加 `204`，語意上是封存而非真刪                                                                                                                                                                                                                             | 規格用語是「刪除」，且平台沒有真正清掉任務的操作                                                                   | 以 `POST` 子資源（例如封存動作）命名；由 `api-contract.md` 對照 A1 的動詞規則定案                                                                                                                       |
