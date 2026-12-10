# System Design

本 change 實作規格 03-01 任務列表的後端：讀列表（搜尋、三個篩選、排序、分頁）、讀篩選器選項與「新增任務」入口的可見性、刪除（移到封存）草稿任務，程式放在業務模組 `task`。範圍與邊界以 `system-analysis.md` 為準。clarification 已定案（Q1–Q3、D1–D24、P1–P8），下文照定案寫，各決議的落點見最後一節「clarification 決議的落點」。

依 clarification Q3、D24 與調整後的 D1，任務層授權拆成共用單 #1019，以 blocked-by 排在本單之前：

- `task`、`task_config_version`、`task_membership` 三張表的 model 與 migration 都由 #1019 落地；本單不建任何資料表、沒有 migration，只讀這三張表
- 任務成員身分的讀取與任務層權限格的判定，是 #1019 在 `app/core/` 落地的共用判定；本單只呼叫它，不改 `app/core/`

端點與 `api-contract.md` 一致：

| operationId                | 路徑                                   | 用途                                                              |
| :------------------------- | :------------------------------------- | :---------------------------------------------------------------- |
| `listTasks`                | `GET /api/v1/tasks`                    | 列表：關鍵字、輸出類型、標記階段、狀態、`limit`、`offset`         |
| `getTaskListAccess`        | `GET /api/v1/task-list-access`         | 「新增任務」入口是否顯示（與列表是否讀得到無關）                  |
| `getTaskOutputTypeCatalog` | `GET /api/v1/task-output-type-catalog` | 篩選器與標籤用的輸出類型名單（key、順序、依語言的名稱、標籤分組） |
| `deleteTask`               | `DELETE /api/v1/tasks/{taskId}`        | 把草稿任務移到封存，成功 `204`                                    |

## 元件清單

模組目錄 `backend/app/modules/task/`，一個業務模組一個資料夾；`task`、`task_config_version`、`task_membership` 的 model 依 `backend-modules.mdx` §預定模組與資料表歸屬 也在這個模組，由 #1019 建立，本單在同一個目錄加檔案。`task` 與其他業務模組沒有 import 關係，所以不新增 `ignore_imports`（使用者姓名、頭像這次不顯示；`users` 只以資料庫層的 FK 參照，不 import `account`）。

| 層           | 元件（檔案）                                                                                                                                                             | 職責                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | 新增／沿用                                                                |
| :----------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------ |
| Router       | `TaskRouter`（`router.py`）                                                                                                                                              | 四個端點；`list_tasks` 逐一宣告 query 參數（沒宣告的參數被忽略，所以「要看哪些人的任務」之類的參數不會進到 service），參數名是 camelCase（`outputType`、`annotationStage`），網址上的名稱由前端換算（D8）；掛 `require_permission(task.list.view)`；`outputType` 的名單驗證排在授權依賴之後（以端點自己的 query 參數驗證，或宣告在 `grant` 之後的依賴），那一格關掉時一律先回 `403`；取呼叫者的語言傳給 service；`delete_task` 呼叫 `utc_now()` 後把 `now` 傳給 service；成功外層用 `ok()`，三個讀取端點回 `Cache-Control: private, no-store` | 新增；`require_permission`、`ok`、`utc_now` 沿用 `app/core/`              |
| Service      | `TaskListService`（`service/listing.py`）                                                                                                                                | 依呼叫者的系統角色決定可見範圍（平台成員只看自己有效參與的、系統管理員看全部未封存的）；把關鍵字展開成「名稱、狀態集合、輸出類型集合」三種條件；組出回應的 allowlist 欄位與每列的 `canDelete`、`canViewDetail`（後者經 #1019 的任務層判定）；`access` 算「新增任務」是否顯示                                                                                                                                                                                                                                                                  | 新增                                                                      |
| Service      | `TaskArchiveService`（`service/archiving.py`）                                                                                                                           | 刪除草稿任務：以一個條件式 `UPDATE` 封存，沒更新到列時依固定順序判斷 `404`（不存在或已封存）、`404`（非系統管理員且在該任務沒有任何有效角色，D13）、`403`、`409`；自己 commit                                                                                                                                                                                                                                                                                                                                                                 | 新增                                                                      |
| Service      | `build_keyword_match`（`service/search.py`）                                                                                                                             | 純函式：把關鍵字依語言比對狀態、標記階段、輸出類型的內部值與顯示文字，回 `KeywordMatch`；逐欄比對，不跨欄湊字                                                                                                                                                                                                                                                                                                                                                                                                                                 | 新增                                                                      |
| 設定         | `OutputTypeCatalog`（`output_types.py` 與 `output_types.json`）                                                                                                          | 八種輸出類型的 key、順序與中英文名稱，來自資料檔，不在程式裡寫八個分支（Hard Rule 5、D2）；03-02 沿用並在同一份檔案擴充每一種的設定                                                                                                                                                                                                                                                                                                                                                                                                           | 新增（見下方「搜過什麼」）                                                |
| 常數         | `TaskStatuses`（`statuses.py`）                                                                                                                                          | 五個狀態的 key 與中英文名稱、標記階段兩個 key 與名稱、「未建立清單」的名稱、`stage_of(status)`。名稱只用來比對關鍵字，不回給前端；前端顯示的文字在語言檔，兩份都要與 03-01 Q31 逐字相同，由比對測試守住（P4）。狀態機本身屬 service，這裡只放名稱與狀態到階段的對應                                                                                                                                                                                                                                                                           | 新增                                                                      |
| Repository   | `TaskRepository`（`repository.py`）                                                                                                                                      | `page` 讀一頁列表與總筆數（同一組條件），回 `TaskPage`：每列是 allowlist 需要的欄位，加上呼叫者在該任務的有效角色；條件式封存；封存失敗後重讀任務；回 dataclass，不回 ORM。有效成員的條件只認 `active`（D4），與 #1019 的成員身分讀取用同一個條件                                                                                                                                                                                                                                                                                             | 新增                                                                      |
| 授權（core） | `TaskMembershipReader`（`app.core.authz` 的 Protocol）                                                                                                                   | 刪除沒更新到列時，重讀呼叫者在該任務的有效角色                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | 沿用；實作與 `app.state.task_membership_reader` 的組裝由 #1019 落地       |
| 授權（core） | 任務層授權的共用判定（#1019；下圖以佔位名 `TaskLayerAuthz` 表示）                                                                                                        | 每列 `canViewDetail`：呼叫者在該任務有有效的任務角色，而且那個角色在 `task.detail.view` 那一格開啟                                                                                                                                                                                                                                                                                                                                                                                                                                            | 沿用（#1019 落地）；類別或方法名與簽章以 #1019 為準，本單不在 core 新增它 |
| Model        | `Task`、`TaskConfigVersion`、`TaskMembership`（`models/`）                                                                                                               | 三張表的 ORM 對映；欄位以[候選資料表字典](../../../docs/diagrams/architecture/data-table-dictionary.mdx)為準；本單只讀，列表從 `TaskConfigVersion` 只取 `config_payload` 的 `outputs`                                                                                                                                                                                                                                                                                                                                                         | 沿用（#1019 落地，D24）                                                   |
| Schema       | `TaskListItem`、`TaskListAccessData`、`TaskOutputTypeCatalogData`、`OutputTypeOption`（回應，繼承 `ResponseModel`）；`TaskListQuery`（service 的輸入，frozen dataclass） | 回應只列 allowlist 欄位；列表的外層是 `PaginatedResponse[TaskListItem]`                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | 新增；`PaginatedResponse`、`ResponseModel` 沿用                           |
| 錯誤         | `TaskDeleteForbiddenError`（`403 TASK_DELETE_FORBIDDEN`）、`TaskNotDraftError`（`409 TASK_NOT_DRAFT`）（`errors.py`）                                                    | 兩種使用者可修正的拒絕；其餘沿用 `NotFoundError`（`404`）、`PermissionDeniedError`（`403 PERMISSION_DENIED`）、`DatabaseUnavailableError`（`503`）                                                                                                                                                                                                                                                                                                                                                                                            | 新增兩個；其餘沿用                                                        |

**沿用的 `app/core/` 元件**：`get_current_principal`（授權第 1、2 步，帳號當下的狀態與系統角色）、`require_permission` 與 `AccessGrant`（第 3 步，`task.list.view` 是平台層的鍵，兩種系統角色各有一格）、`Authorizer.allows_system_role`（算「新增任務」是否顯示，讀 `task.create` 那一格，格關了回 `false` 而不是拒絕）、`TaskMembershipReader`（實作由 #1019 落地）、#1019 的任務層授權共用判定、`PaginatedResponse`（A3 的七個欄位）、`ok`、`utc_now`、`NotFoundError`、`DatabaseUnavailableError`、`Base`、`UtcDateTime`、`NAMING_CONVENTION`、`get_db`。

**新增共用元件搜過什麼（R1）**：`backend/app` 全部（含 `app/core/`、`app/modules/`、`app/i18n/`）沒有任何輸出類型、任務狀態或標記階段的清單與名稱，也沒有「依請求語言比對顯示文字」的 helper；`app/core/i18n.py` 的 `MessageCatalog` 只管錯誤訊息，目錄檔鍵有同步檢查，把八個輸出類型塞進去會讓「加一種類型」要改兩份語言檔與程式，所以輸出類型名單放在 `task` 模組自己的資料檔。這次的新增元件只有 `task` 模組自己用，沒有放進 `app/core/` 的理由；03-02、03-03 要用時從 `app.modules.task` 的 service 取。任務層授權的共用判定由 #1019 新增，不在本單重寫；成員身分讀取同樣沿用 #1019 的實作，不在 `TaskRepository` 另寫一份逐任務的查詢。

## 分層與類別

Router 只依賴 service 與 `app/core/` 的授權依賴，不碰 repository（契約 `Routers do not use the data layer`）；Model 只畫屬性，表與表的關聯、多重性以字典與 ER 為準。圖中的 `TaskLayerAuthz` 是佔位名，代表 #1019 提供的任務層判定，只表示依賴方向；它的類別或方法名、簽章以 #1019 落地的為準。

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
    +__init__(db AsyncSession, *, authorizer Authorizer, task_authz TaskLayerAuthz, catalog OutputTypeCatalog)
    +list_tasks(principal Principal, query TaskListQuery, locale str) PaginatedResponse~TaskListItem~
    +access(role SystemRole) TaskListAccessData
    +output_type_catalog(locale str) TaskOutputTypeCatalogData
  }
  class TaskArchiveService {
    <<service archiving.py>>
    +__init__(db AsyncSession, *, memberships TaskMembershipReader)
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
  }
  class Task {
    <<model 共用單落地>>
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
    <<model 共用單落地>>
    +id UUID
    +task_id UUID
    +version_no int
    +config_payload dict
    +content_digest str
    +created_at datetime
  }
  class TaskMembership {
    <<model 共用單落地>>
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
  class TaskLayerAuthz {
    <<core 共用單提供 佔位名>>
  }
  class TaskMembershipReader {
    <<core protocol 實作由共用單落地>>
    +active_roles(db AsyncSession, task_id UUID, user_id UUID) frozenset~TaskRole~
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
  TaskListService --> Authorizer : access 讀 task.create
  TaskListService --> TaskLayerAuthz : canViewDetail 讀 task.detail.view
  TaskListService ..> TaskListItem
  TaskListService ..> PaginatedResponse
  TaskArchiveService --> TaskRepository
  TaskArchiveService --> TaskMembershipReader : 沒更新到列時重讀有效角色
  TaskArchiveService ..> TaskDeleteForbiddenError
  TaskArchiveService ..> TaskNotDraftError
  TaskRepository --> Task
  TaskRepository --> TaskConfigVersion
  TaskRepository --> TaskMembership
```

職責分層與目錄（`app/modules/task/`）：

| 層         | 檔案                                                               | 說明                                                                                         |
| :--------- | :----------------------------------------------------------------- | :------------------------------------------------------------------------------------------- |
| Router     | `router.py`                                                        | 見上圖                                                                                       |
| Service    | `service/`（套件）                                                 | `listing.py`、`archiving.py`、`search.py`；呼叫端只從 `service/__init__.py` import（B11）    |
| Repository | `repository.py`                                                    | 超過 400 行時拆成 `repository/` 套件                                                         |
| Models     | `models/`（套件）                                                  | 三個 model 的檔案都由 #1019 建立（D24），本單不加 model 檔，只從 `models/__init__.py` import |
| Schemas    | `schemas.py`                                                       | 回應與 `TaskListQuery`                                                                       |
| 其他       | `output_types.py`、`output_types.json`、`statuses.py`、`errors.py` | 設定、常數與錯誤                                                                             |

## 關鍵情境

每張圖的標題是規格 03-01 驗收標準的名稱，圖止於 Router 回傳回應。四個端點的授權依賴都是 `require_permission(task.list.view)`，圖中以 `Perm` 表示；`Authz` 是它背後的 `Authorizer`；`TaskAuthz` 是 #1019 的任務層判定，`Members` 是 `TaskMembershipReader` 的實作（#1019 落地）。S45「成員資格失效後看不到那個任務」與 S63「封存後不再出現」共用 S01 的篩選條件（只認有效成員、排除已封存）；S52「沒有權限時停在列表」靠每列的 `canViewDetail`，另畫一張圖。

### Scenario: 平台成員只看到自己參與的任務

```mermaid
sequenceDiagram
  participant Client
  participant Auth as get_current_principal
  participant Perm as require_permission(task.list.view)
  participant Router as TaskRouter
  participant Service as TaskListService
  participant Repo as TaskRepository
  participant TaskAuthz as 任務層判定（共用單）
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
      DB-->>Repo: 筆數與列（輸出類型只取 config_payload 的 outputs，另帶呼叫者在各任務的有效角色）
      Repo-->>Service: TaskPage
      Service->>TaskAuthz: 這一頁各列的有效角色與 task.detail.view
      TaskAuthz->>DB: 讀任務層的格（只讀，不快取）
      TaskAuthz-->>Service: 每列 true 或 false（格關閉、缺列或版本列缺漏是 false，不拒絕）
      Service->>Service: 轉成 allowlist 欄位：標記階段由狀態推出、canDelete = 草稿且為有效專案負責人、canViewDetail = 上一步的結果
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
  participant TaskAuthz as 任務層判定（共用單）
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
    DB-->>Repo: 筆數與列，另帶這位管理員在各任務的有效角色
    Service->>TaskAuthz: 各列的有效角色與 task.detail.view
    TaskAuthz-->>Service: 他沒有任務角色的列是 false，有角色的列依那些角色的格
    Service->>Service: canDelete = 草稿（不看任務角色）、canViewDetail = 上一步的結果
    Router-->>Client: 200 envelope（沒有「我的任務／全平台」參數）
  end
```

### Scenario: 沒有權限時停在列表

「看不了這個任務的詳情」不分原因（03-01 §點任務進入任務詳情 第 3 條）：沒有任務角色的系統管理員、只有標記員角色的人，以及角色那一格被系統管理員關掉的專案負責人或審核員，那一列都是 `canViewDetail = false`。`canViewDetail` 等於「有效的任務角色」而且「`task.detail.view` 那一格開啟」，判定經 #1019 的共用判定（與授權第 2、3 段同一套規則）；本單只呼叫它，不改 core。後端照常回整個列表，停在列表與顯示「無權限檢視任務詳情」由前端依這個布林處理。

```mermaid
sequenceDiagram
  participant Client
  participant Perm as require_permission(task.list.view)
  participant Router as TaskRouter
  participant Service as TaskListService
  participant Repo as TaskRepository
  participant TaskAuthz as 任務層判定（共用單）
  participant DB

  Client->>Perm: GET /api/v1/tasks（cookie）
  Perm->>Router: AccessGrant（task.list.view 已通過）
  Router->>Service: list_tasks(grant.principal, query, locale)
  Service->>Repo: page(scope, filters, limit, offset)
  Repo->>DB: 一頁的任務與呼叫者在各任務的有效角色
  Repo-->>Service: TaskPage
  Service->>TaskAuthz: 各列的有效角色與 task.detail.view
  TaskAuthz->>DB: 讀任務層的格（只讀，不快取）
  alt 呼叫者在該任務沒有任何有效角色（例如系統管理員）
    TaskAuthz-->>Service: false
  else 有效角色的格有一格缺列、版本列缺漏，或全部關閉（例如只有標記員角色，或專案負責人的那一格被關掉）
    TaskAuthz-->>Service: false
  else 有效角色的格都在，而且至少一格開啟
    TaskAuthz-->>Service: true
  end
  Service-->>Router: PaginatedResponse（看不了詳情的列照常回，canViewDetail = false）
  Router-->>Client: 200 envelope（不因某一列看不了詳情而拒絕整個列表）
```

### Scenario: 那一格關掉就進不來

S05「那一格缺列也進不來」、S06「系統管理員的全平台範圍也要過那一格」是同一條路徑：列表、新增任務入口、輸出類型名單與刪除四個端點的每一次呼叫都重新讀矩陣，格一關，下一個請求就在第 3 步被擋下，service 與 repository 都不會執行。授權依賴先於參數驗證執行，所以帶著無效參數的請求也回 `403`，不回 `422`（P6）。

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
    Note over Router,DB: Router、Service、Repository 都沒有執行，參數也還沒驗證，刪除請求不會封存任何任務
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

S08「關鍵字部分符合」、S09「用畫面上的狀態文字搜尋」、S48「搜尋只比對目前語言」、S49「搜尋不比對更新時間」、S72「搜尋不跨欄湊字」走同一條路徑。語言取自 `Accept-Language`，由 Router 解析後以參數交給 service（service 不讀標頭，D16）。任務只有一個名稱（clarification Q1），名稱照存的值部分比對，不分介面語言；三種分類欄位比對內部的值與目前語言的顯示文字，含草稿任務的「未建立清單」／`No List Yet`（D15）。S48 由 spec-writing 依 Q1 改寫成以分類欄位的另一種語言文字驗證。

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
  Note over Search: 去頭尾空白，空字串回 None（等於沒有關鍵字）<br/>小寫後逐欄比對：狀態、標記階段、輸出類型各自的內部值與目前語言的顯示文字<br/>每一欄只比自己的文字，不把兩欄接起來
  Search-->>Service: KeywordMatch（名稱用的 LIKE 樣式、命中的狀態集合、命中的輸出類型集合）
  Service->>Repo: page(scope, filters(keyword=KeywordMatch), limit, offset)
  Repo->>DB: WHERE lower(name) LIKE 樣式 ESCAPE OR status IN 命中集合 OR outputs 文字含任一命中 key
  Note over Repo,DB: 樣式的 %、_、\ 先跳脫，全部以參數綁定，不比對 updated_at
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
  Router->>Router: 授權依賴之後，以 OutputTypeCatalog 驗證 outputType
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

標記階段與狀態兩個篩選走同一條路：Router 以列舉型別驗證值（不認得回 `422`）；標記階段在 `task_run` 落地之前轉成狀態集合（D1），兩個篩選同時有值時取交集，結果可能為空。

### Scenario: 換頁保留篩選條件

S16「預設依更新時間由新到舊」、S20「網址上的頁次無效」、S11、S15、S27 的後端部分都在這裡：排序固定 `updated_at DESC, id DESC`，`id` 是唯一尾鍵，翻頁不重複、不漏列。API 維持 `limit`、`offset`，下一頁用回應的 `nextOffset`，點頁碼時才由前端換算偏移量（D14）。

頁次超出時後端不替前端改頁：照樣回 `200`、空 `items` 與實際的 `total`。前端依 03-01-S20 把網址帶進來、超出結果的頁次當成無效，以第一頁重新請求並整理網址；只有語言切換後結果變少而超出時，才停在新結果的最後一頁（03-01 Q25，clarification P1）。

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
    Repo->>DB: count(*)，SELECT ... ORDER BY updated_at DESC, id DESC LIMIT 20 OFFSET 20
    DB-->>Repo: total 與列
    alt offset 大於等於 total
      Repo-->>Service: 空列（不是 404）
    end
    Service-->>Router: PaginatedResponse（items、total、limit、offset，hasMore、totalPages、nextOffset 由前四者推導）
    Router-->>Client: 200 envelope（狀態篩選仍套用，超出範圍時 items 為空、total 照實，頁次怎麼調整由前端依 S20 與 Q25 決定）
  end
```

### Scenario: 列表載入失敗

輸出類型名單讀不到時，前端同樣把整區當成列表載入失敗，「重試」一併重讀名單與列表（D21）；後端這一側沒有差異，名單端點執行中只會回 `401`、`403`、`406` 與基礎設施的 `5xx`。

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
  Note over Service: principal.role 是 user，leader_user_id = principal.user_id
  Service->>Repo: archive_draft(task_id, actor, now, leader_user_id)
  Repo->>DB: UPDATE task SET archived_at, archived_by_user_id, updated_at WHERE id AND status = draft AND archived_at IS NULL AND EXISTS 有效專案負責人
  DB-->>Repo: 影響 1 列
  Service->>DB: commit
  Router-->>Client: 204（沒有 body，任務資料保留，不真的刪除）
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
  Note over Service: principal.role 是 super_admin，leader_user_id = None，不查任務角色
  Service->>Repo: archive_draft(task_id, actor, now, leader_user_id=None)
  Repo->>DB: UPDATE ... WHERE id AND status = draft AND archived_at IS NULL
  DB-->>Repo: 影響 1 列
  Service->>DB: commit
  Router-->>Client: 204（他在該任務沒有任務角色，詳情仍進不去，不受影響）
```

### Scenario: 刪除前權限失效時先顯示無權限

「無權限」先於「狀態不允許」：呼叫者已不是專案負責人、任務同時也不是草稿時，回 `403 TASK_DELETE_FORBIDDEN`（仍有別的有效角色）或 `404 NOT_FOUND`（已沒有任何有效角色，D13），不回 `409`。看不到的資源回 `404`，與任務不存在同一個回應；前端把這兩種都顯示成「無權限刪除任務」（D20）。

```mermaid
sequenceDiagram
  participant Client
  participant Perm as require_permission(task.list.view)
  participant Router as TaskRouter
  participant Service as TaskArchiveService
  participant Repo as TaskRepository
  participant Members as TaskMembershipReader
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
    Service->>Members: active_roles(db, task_id, user_id)
    Members->>DB: 只認 active 的成員資格
    alt 呼叫者在該任務沒有任何有效角色
      Router-->>Client: 404 NOT_FOUND（與任務不存在同一個回應，D13）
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
  participant Members as TaskMembershipReader
  participant DB

  Client->>Perm: DELETE /api/v1/tasks/{taskId}（任務在確認視窗開著時被推進到試標中）
  Perm->>Router: AccessGrant
  Router->>Service: archive(principal, task_id, now)
  Service->>Repo: archive_draft(..., leader_user_id)
  Repo->>DB: 條件式 UPDATE
  DB-->>Repo: 影響 0 列（status 已不是 draft）
  Service->>Repo: find_for_archive(task_id)
  Service->>Members: active_roles(db, task_id, user_id)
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
    Router-->>Client: 503 或 500 錯誤外層，任務仍未封存，仍在列表上
  end
  Note over Client,Router: 前端把這類回應（含連不上後端）顯示成「刪除未完成，任務仍在列表上，請重試」，重試是同一個冪等的條件式 UPDATE
```

## 權限檢查點

授權依 [security-agent-rules S3](../../../docs/development/rules/security-agent-rules.mdx#s3-授權的四段順序) 的四段順序，權限不超出 PRD §權限矩陣：平台成員「03 任務列表」`R (o)`、系統管理員 `R`；「03 新增任務」；專案負責人「03 刪除草稿任務」，系統管理員刪草稿走矩陣之外的硬邊界；每列的 `canViewDetail` 對到「03 任務詳情」專案負責人 `R/E`、審核員 `R`，只回布林，不放寬任何操作。每個請求都重新判定，沒有任何快取。

| 步驟                      | `listTasks`                                                                                                                                                                                                                                                                                        | `getTaskListAccess`                                               | `getTaskOutputTypeCatalog`  | `deleteTask`                                                                                                                                                                                                                                               |
| :------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------- | :-------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 登入者與帳號狀態        | `get_current_principal`：cookie、帳號啟用、角色取自資料庫（`role` claim 不算數）                                                                                                                                                                                                                   | 同左                                                              | 同左                        | 同左；寫入端點另由 `CsrfMiddleware` 在路由之前驗 CSRF                                                                                                                                                                                                      |
| 2 系統角色與任務成員身分  | 平台層操作，不宣告 `task_id_param`，所以沒有 2b 的閘門；成員身分是篩選條件：服務層以 `principal.role` 決定「全部未封存」或「只含自己的有效成員資格」；每列另帶呼叫者在該任務的有效角色，給第 3、4 步的每列布林用                                                                                   | 同左，不查成員身分                                                | 同左，不查成員身分          | 路徑的 `taskId` 不放進 `require_permission`（任務層的鍵 `task.delete` 尚未啟用，宣告它會一律 `403`，D3）；成員身分在第 4 步以條件式 `UPDATE` 與 `TaskMembershipReader.active_roles`（#1019 的實作）判定                                                    |
| 3 permission key 與矩陣格 | 閘門是 `task.list.view`：平台層，只看呼叫者系統角色那一格，缺列、版本列缺漏、關閉都是 `403 PERMISSION_DENIED`。每列的 `canViewDetail`：任務層 `task.detail.view`，等於「有效的任務角色」而且「那一格開啟」，判定經 #1019 的共用判定（S3 第 2、3 段同一套規則），不成立時是 `false`，不拒絕整個列表 | 同左；`canCreateTask` 另讀 `task.create` 那一格，不拒絕、只回布林 | 同左，只有 `task.list.view` | `task.list.view`（刪除也是「向平台存」的操作，格被關掉時擋下，任務不會被封存）；不使用 `task.delete`（D3）                                                                                                                                                 |
| 4 附加條件                | 範圍只由 `principal` 決定，query 參數不參與；每列 `canDelete` = 草稿，而且呼叫者是系統管理員或該任務的有效專案負責人，不讀矩陣（D3）                                                                                                                                                               | 無                                                                | 無                          | 判定順序固定為：任務不存在或已封存（`404`）→ 非系統管理員且在該任務沒有任何有效角色（`404`，D13）→ 非系統管理員且不是有效專案負責人（`403 TASK_DELETE_FORBIDDEN`）→ 狀態不是草稿（`409 TASK_NOT_DRAFT`）；系統管理員跳過兩個角色判斷，不看他有沒有任務角色 |

本單只呼叫 #1019 的共用判定，不改 `app/core/`；每列怎麼呼叫（逐列或一次一批）依 #1019 的介面，效能顧慮見 T9。

**欄位遮蔽與答案隔離**：回應以 `TaskListItem` allowlist，只有 `id`、`name`、`outputTypes`、`annotationStage`、`status`、`updatedAt`、`canDelete`、`canViewDetail`；沒有建立者、成員名單、成員角色、封存人與封存時間、設定內容。repository 回 dataclass，不回 ORM；輸出類型只取 `config_payload` 的 `outputs` 路徑，整份設定快照不載入；每列的有效角色只在 service 裡算布林，不放進回應。這一頁沒有依角色遮蔽的欄位，所有角色的欄位集合相同；兩個每列布林只描述呼叫者自己的權限，不描述別人。標記員、審核員能到達的這些端點，回應與資料來源都不含標記結果、標準答案或測試集辨識資訊（`task` 模組這次沒有任何一張表存答案，也不讀 `dataset_item_private`），符合 Hard Rule 6。

**任務類型由設定驅動（Hard Rule 5）**：程式裡沒有「單一標籤」「實體辨識」這類分支；輸出類型的名單、順序與名稱只來自 `output_types.json`，列表、篩選與搜尋都從 `OutputTypeCatalog` 讀（D2）。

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

標記階段由狀態推出（D1，`task_run` 尚未落地）：`draft` 沒有階段，顯示「未建立清單」；`dry_run_in_progress`、`waiting_iaa_confirmation` 是 `dry_run`；`official_run_in_progress`、`completed` 是 `official_run`。對應函式 `stage_of(status)` 只放在 `statuses.py`，`task_run` 落地後改成讀 `run_type`，兩種算法在五個狀態的合法轉移下同值。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`

本分支在回修之前已改過這份常駐文件，見下表前兩欄。**這次回修依主 session 指示沒有動常駐文件**：`task`、`task_config_version`、`task_membership` 的部分改由 #1019 負責（Q3、D24），之後再一次同步；第三欄是本次回修與常駐文件不一致、到時要同步的地方。

| 節                    | 本分支已做的異動                                                                                                                                      | 與本次回修不一致、待同步的地方                                                                                                                                                                                                                                                                                                                                                          |
| :-------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| §預定模組與資料表歸屬 | 改 `task` 列的現況：03-01 規劃中，先落地 3 張表（`task` 分批），其餘表未實作                                                                          | 三張表都由 #1019 落地；03-01 的列表與刪除不建表，只讀這三張（D24）                                                                                                                                                                                                                                                                                                                      |
| §task（新增一節）     | 分層表、Class 圖、列表與刪除兩個主要 Sequence 圖、模組掛載（`tags=["task"]`、`OPENAPI_TAGS` 在 `dashboard` 與 `admin` 之間）、`ignore_imports` 無新增 | 開頭段落「資料表先落地三張」改成三張由 #1019 落地，刪除的判斷順序加 D13 的 `404`；分層表 Service 列的 `options` 改成 `access`（P5），Models 列改成三個都由 #1019 落地；Class 圖加任務層判定與 `TaskMembershipReader` 的依賴，`TaskRepository` 去掉 `active_roles`，`TaskListService` 到 `Authorizer` 的標籤改成 `access`；列表那張 Sequence 圖的 `canViewDetail` 改成經任務層判定（Q3） |
| §決策紀錄             | 新增一列：規劃，待實作後依程式校正                                                                                                                    | 同步時另加一列，記這次依 clarification 的調整                                                                                                                                                                                                                                                                                                                                           |

`app/core/` 的基礎建設本單沒有異動，§後端基礎建設不改；任務層授權的共用判定與成員身分讀取寫進常駐文件由 #1019 負責。`error-codes.mdx` 與 `endpoint-authorization.mdx` 見 `api-contract.md` §常駐文件異動。

## 資料模型異動

- 字典：`docs/diagrams/architecture/data-table-dictionary.mdx`
- ER：`docs/diagrams/architecture/database-schema.er.json`
- 檢查：`pnpm check:er` 通過（本分支先前改過的字典與 ER 已同步；這次回修沒有動這兩份）

**本單沒有 migration，也不建任何資料表**（D24）：`task`、`task_config_version`、`task_membership` 三張都由 #1019 落地，本單只讀。D1 的其餘部分留在本單：標記階段由 `status` 推出，驗收用測試種子。字典與 ER 的欄位表仍是整張表的目標形狀，沒有刪欄。

下表是本單讀這三張表時依賴的欄位與索引；建表、約束、可逆性與雙資料庫的建表差異都由 #1019 負責，這裡只寫讀取面。

| 表                    | 異動                                | 本單讀的欄位與需要的索引                                                                                                                                                                                                                                                                                                      | 波及的表（依字典 FK 與被參照） | Alembic migration 可逆 | SQLite 與 PostgreSQL 的差異（讀取面）                                                                                                                                      |
| :-------------------- | :---------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------- | :--------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `task`                | 無：#1019 落地，本單只讀（Q3、D24） | D1 第一批九欄：`id`、`created_by_user_id`、`current_config_version_id`、`name`、`status`、`archived_at`、`archived_by_user_id`、`created_at`、`updated_at`；刪除只寫 `archived_at`、`archived_by_user_id`、`updated_at` 三欄，不改結構。`status` 的 CHECK 限五值；列表的排序需要索引 `ix_task_updated_at_id (updated_at, id)` | 無                             | 本單沒有 migration     | 名稱比對用 `lower(name) LIKE`，SQLite 的 `lower()` 只轉 ASCII（T4）                                                                                                        |
| `task_config_version` | 無：#1019 落地，本單只讀（D24）     | `task_id`、`id`（經 `task.current_config_version_id` 取當前版本）、`config_payload` 的 `outputs[]`；`outputs[]` 的每一項是輸出類型清單的 key                                                                                                                                                                                  | 無                             | 本單沒有 migration     | `config_payload` 在 PostgreSQL 是 `json`、SQLite 是 JSON 文字；列表以 `outputs` 取值，兩邊取值語法不同，由 SQLAlchemy 的 JSON 索引運算子轉譯，須雙資料庫整合測試驗證（T2） |
| `task_membership`     | 無：#1019 落地，本單只讀（Q3、D24） | `task_id`、`user_id`、`task_role`、`membership_status`（只認 `active`，D4）；平台成員的可見範圍需要索引 `ix_task_membership_user_status (user_id, membership_status)`                                                                                                                                                         | 無                             | 本單沒有 migration     | 無特別差異                                                                                                                                                                 |

`status` 的五個值與兩個索引目前只寫在本分支的字典與 ER，要隨三張表交給 #1019 一起建立；#1019 落地時沒有建這兩個索引的話，列表的排序與可見範圍仍正確，只是失去索引支撐（T3）。

本分支先前改了字典與 ER 的六處文字（含字典的決策紀錄一列），都沒有改欄位集合。歸屬如下，屬於三張表的部分交給 #1019 一起落地，本單不再改：

| 改了什麼                                                                                                      | 歸屬                                                                      |
| :------------------------------------------------------------------------------------------------------------ | :------------------------------------------------------------------------ |
| `task.status` 的五個 key                                                                                      | #1019（`task`）                                                           |
| `task.updated_at` 的索引 `ix_task_updated_at_id (updated_at, id)`                                             | #1019（`task`）                                                           |
| `task` 的「這張表分批落地」一段（第一批九欄）                                                                 | #1019（`task`）                                                           |
| `config_payload.outputs[]` 的每一項是輸出類型清單的 key                                                       | #1019（`task_config_version`）；名單本身由本單的 `OutputTypeCatalog` 提供 |
| `task_membership.user_id` 的索引 `ix_task_membership_user_status (user_id, membership_status)`                | #1019（`task_membership`）                                                |
| 標記階段在 `task_run` 落地前由 `status` 推出（字典 §`task` 組不進表的推導值、ER 的 `task_run.run_type` 說明） | 本單（不是三張表的欄位，是列表的推導規則）                                |
| 字典 §決策紀錄 2026-12-09 那一列（把上面各項與「三張表由本單落地」寫在一起）                                  | 同步時拆開：三張表的部分改記在 #1019，推導規則留在本單                    |

本單沒有 schema 變更，不需要 `dba` 的 migration 與「已落地」標記；三張表的已落地標記由 #1019 加，`pnpm check:er` 隨 #1019 的 revision 比對。

種子的分工：沒有正式的建立任務入口，驗收資料靠測試專用的種子（單元與整合測試用 `backend/tests/factories/tasks.py` 以 ORM 寫入，e2e 比照 `e2e/shared/account_db.py` 的做法新增 `e2e/shared/task_db.py`），兩者都不放進 `app/`，也不隨 migration 寫入正式資料。#1019 若已為三張表建了測試工廠，本單沿用並補上列表需要的資料（多種輸出類型、五個狀態、已封存與停用的成員），不另寫一份。

## 給使用者的介面說明

本次無共用元件異動：本單沒有新增或修改 `backend/app/core/` 下的任何檔案。任務層授權的共用判定與成員身分讀取由 #1019 新增，它的介面說明寫在 #1019 的 system-design。`task` 模組內的 `OutputTypeCatalog` 與 `build_keyword_match` 只有本模組使用；03-02 沿用 `OutputTypeCatalog` 時另在該 change 說明。

## 技術待決問題與風險

| #   | 問題                                                                                                                                                                                                                                                                                                                                                                   | 處理方式                                                                                        |
| :-- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------- |
| T1  | **交易邊界**：列表與兩個讀取端點只讀，不 commit；`deleteTask` 由 `TaskArchiveService` 擁有交易，單一條件式 `UPDATE` 加 `commit`，失敗 `rollback`；API 用 async session，這次沒有 worker 與 Celery，不涉及同步 session                                                                                                                                                  | 照 B4                                                                                           |
| T2  | **JSON 取值的雙資料庫可攜性**：輸出類型篩選與搜尋要判斷 `config_payload` 的 `outputs` 陣列是否含某個 key。採「取出 `outputs` 子樹、轉成文字、比對 `"key"`」，key 只含小寫字母與底線，加引號後不會誤中別的 key，且完全沒有方言分支；SQLite 的 `JSON_QUOTE(JSON_EXTRACT(...))` 與 PostgreSQL 的 `json -> 'outputs'` 轉文字格式不同，比對字串只含引號與 key，不受空白影響 | 實作時以兩資料庫的整合測試確認；若 SQLAlchemy 在任一邊產生不同的子樹文字，才回頭討論方言分支    |
| T3  | **效能**：名稱與輸出類型的 `LIKE '%x%'` 用不到索引，總筆數另需一次 `count`；`OFFSET` 越大越慢。Lite 與目前規模（每人只看自己的任務、管理員看全部）可接受；成員可見範圍由 `ix_task_membership_user_status` 與 `UNIQUE (task_id, user_id, task_role)` 支撐                                                                                                               | 不預先優化；出現實際瓶頸再另開 issue                                                            |
| T4  | **大小寫比對的兩資料庫差異**：用 `lower(name) LIKE lower(樣式)` 取代 `ILIKE`，讓兩邊走同一段程式；PostgreSQL 的 `lower()` 認得 Unicode，SQLite 只轉 ASCII，所以非 ASCII 的大小寫（例如帶重音的拉丁字母）在 SQLite 上不會被忽略。規格的例子是中文與英文字母                                                                                                             | 接受；寫進測試的已知差異                                                                        |
| T5  | **語言取自 `Accept-Language`**（D16）：列表結果隨語言改變，前端已用同一個標頭送介面語言（A6、A8）；回應不給快取（`private, no-store`），並加 `Vary: Accept-Language`                                                                                                                                                                                                   | 照 D16                                                                                          |
| T6  | **成員身分讀取與 `app.state.task_membership_reader`**：`TaskMembershipReader.active_roles` 的實作與在 `create_app` 的組裝由 #1019 落地；本單的刪除重讀與列表每列的任務層判定都依賴它，本單不組裝、不改 `app/main.py` 的這一段                                                                                                                                          | 依 #1019；見 [§新增業務模組的檢查清單](../../../docs/diagrams/architecture/backend-modules.mdx) |
| T7  | **`task` 後補欄位的遷移**：`task` 其餘八個欄位日後以 `ADD COLUMN` 補上，其中有 `NOT NULL` 無預設值者，在已有種子列的環境會失敗                                                                                                                                                                                                                                         | `task` 改由 #1019 落地，交給 #1019 與之後補欄位的 change 決定；本單不建表                       |
| T8  | **接線**：`app/main.py` 的 `_mount_modules` 加 `include_router(task_router, tags=["task"])`；`OPENAPI_TAGS` 在 `dashboard` 與 `admin` 之間加 `task`，並更新 `tests/unit/test_openapi_tags.py` 與 `backend/openapi.json`；`Module layers` 與 `independence` 契約不用改。#1019 沒有端點，所以模組掛載與 tag 由本單加                                                     | 照 §新增業務模組的檢查清單                                                                      |
| T9  | **新的待決：`canViewDetail` 的判定次數**。列表一頁最多 100 列，每列都要判定 `task.detail.view`。若 #1019 的共用判定只有「一次一個任務、自己讀成員身分與矩陣」的形式，一頁要多做最多 100 次成員身分查詢與矩陣讀取。矩陣的格只隨任務角色而變、與任務無關，而這一頁的有效角色 `page` 已經讀出來；所以本單需要它能用已讀出的有效角色判定格，或一次判定一批任務             | 交給 #1019 的設計決定介面；本單照它落地的介面呼叫，不在 `app/core/` 自己加                      |

## clarification 決議的落點

| 決議 | 定案                                                                                                             | 本設計的落點                                                                                          |
| :--- | :--------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------- |
| Q1   | 任務只有一個名稱                                                                                                 | `Task.name`、`TaskListItem.name` 單一欄位；§關鍵情境「切換語言後用新語言的字搜尋」                    |
| Q3   | `canViewDetail` 也看 `task.detail.view` 那一格；任務層授權由 #1019 提供；`task`、`task_membership` 隨 #1019 落地 | 元件清單；Class 圖的 `TaskLayerAuthz` 與 `TaskMembershipReader`；§權限檢查點；§資料模型異動；T6、T9   |
| D1   | 最小集合（依 Q3、D24 調整，三張表都移到 #1019）；標記階段由 `status` 推出；驗收用測試種子                        | §資料模型異動；§狀態的 `stage_of`                                                                     |
| D2   | 輸出類型由 `output_types.json` 經 `getTaskOutputTypeCatalog` 提供                                                | 元件清單的 `OutputTypeCatalog`                                                                        |
| D3   | 不使用 `task.delete`                                                                                             | §權限檢查點第 2、3 步；`canDelete` 不讀矩陣                                                           |
| D4   | 停用、移除都從列表消失，只認 `active`                                                                            | `TaskRepository` 的成員條件；`TaskMembershipReader`                                                   |
| D8   | API 的 query 參數 camelCase，網址上的名稱由前端換算                                                              | 元件清單的 `TaskRouter`                                                                               |
| D10  | 封存不寫稽核                                                                                                     | `TaskArchiveService.archive` 只有一個條件式 `UPDATE`                                                  |
| D13  | 沒有任何有效角色的非管理員刪除回 `404`                                                                           | §關鍵情境「刪除前權限失效時先顯示無權限」；§權限檢查點第 4 步                                         |
| D14  | `limit`／`offset`，下一頁用 `nextOffset`，點頁碼時才由前端換算                                                   | §關鍵情境「換頁保留篩選條件」                                                                         |
| D15  | 分類欄位比對目前語言的顯示文字與內部的值，含「未建立清單」                                                       | `build_keyword_match`                                                                                 |
| D16  | 搜尋語言取自 `Accept-Language`，回應帶 `Vary` 與 `no-store`                                                      | Router 的語言解析；T5                                                                                 |
| D17  | `DELETE /api/v1/tasks/{taskId}`，成功 `204`                                                                      | 端點表；§關鍵情境「刪除草稿任務」                                                                     |
| D21  | 名單讀不到時整區當成列表載入失敗                                                                                 | §關鍵情境「列表載入失敗」；後端沒有差異                                                               |
| D24  | `task_config_version` 也由 #1019 落地；本單不建任何資料表                                                        | 開頭說明；元件清單的 Model 列；Class 圖的 Model 標註；§資料模型異動（本單沒有 migration，只讀三張表） |
| P1   | 網址帶來的頁次超出回第一頁，只有語言切換後超出才停在最後一頁                                                     | §關鍵情境「換頁保留篩選條件」                                                                         |
| P3   | 授權表補 `getTaskOutputTypeCatalog`                                                                              | §權限檢查點                                                                                           |
| P4   | 狀態與標記階段的文字有前端語言檔與 `statuses.py` 兩份，tasks 加比對測試                                          | 元件清單的 `TaskStatuses`                                                                             |
| P5   | Service 方法名統一成 `access`                                                                                    | 元件清單、Class 圖、§關鍵情境「沒有建立任務權限時不顯示新增」                                         |
| P6   | 授權依賴先於參數驗證，`422` 排在 `403 PERMISSION_DENIED` 之後                                                    | 元件清單的 `TaskRouter`；§關鍵情境「那一格關掉就進不來」                                              |

其餘 Q2、D5–D7、D9、D11、D12、D18–D20、D22、D23、P2、P7、P8 是前端行為、規格回寫或驗收歸屬，後端設計沒有差異；後端只回 UTC 時間戳，日期格式與時區由前端處理（D9），`404` 怎麼顯示由前端決定（D20）。
