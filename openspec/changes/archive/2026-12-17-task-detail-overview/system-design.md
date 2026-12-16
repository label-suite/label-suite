# System Design

本 change 的後端只做一件事：提供任務詳情的讀取端點 `getTask`（`GET /api/v1/tasks/{taskId}`），讓共用標頭、六個分頁的外殼與概覽用**一次回應**畫出任務的識別碼、名稱、狀態、標記階段，以及呼叫者自己在這個任務的生效角色與三個可做操作的布林。它是 `task` 模組第一個掛任務層鍵的正式端點，直接沿用 `task-layer-authz` 落地的 `require_permission(task.detail.view, task_id_param="taskId")`，不改 `app/core/`、不改資料表。

照已定案的三件事寫：目錄是模組內分層（`app/modules/task/`），成功回應包一層 envelope，路徑前綴 `/api/v1`。依 system-analysis 的範圍，回合、試標輪、IAA 與資料集總筆數**不在本次新建**（共用基礎先行）；回應不帶這些欄位，概覽以「沒有值」呈現（clarification Q4 定案，見 §技術待決問題 SD-1 與 §clarification 定案的落點）。

## 分層與類別

### 元件清單

| 層          | 元件                                                                                                                             | 新增／修改／沿用           | 職責                                                                                                                                                                                                                                                                                                    |
| :---------- | :------------------------------------------------------------------------------------------------------------------------------- | :------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Router      | `app/modules/task/router.py` 的 `get_task`                                                                                       | 新增                       | `GET /tasks/{taskId}`；依賴 `require_permission(task.detail.view, task_id_param="taskId")` 先於路徑參數驗證執行；把 `AccessGrant` 交給 service，包 envelope，設 `Cache-Control: private, no-store`（沿用同檔的 `_no_store`、`TaskId`、`_ERROR`）。handler 的 docstring 成為公開的操作說明，不寫內部名稱 |
| Router 組裝 | `app/main.py` 的 `OPENAPI_TAGS` 中 `task` 的 `description`                                                                       | 修改                       | 一句英文改成涵蓋任務詳情，例：`Task list, task creation, task details and moving draft tasks to the archive.`（A1 §OpenAPI tag；不含路徑或答案字詞）                                                                                                                                                    |
| Service     | `app/modules/task/service/detail.py` 的 `TaskDetailService`、依賴工廠 `get_task_detail_service`                                  | 新增                       | `get(grant)`：讀任務、算標記階段、算三個可做操作的布林；只讀、不 commit；由 `service/__init__.py` 匯出                                                                                                                                                                                                  |
| Repository  | `app/modules/task/repository/listing.py` 的 `TaskRepository.find_detail`、frozen dataclass `TaskDetailRow`                       | 新增（既有類別加一個方法） | 一個 `SELECT id, name, status FROM task WHERE id = :id AND archived_at IS NULL`；回 `TaskDetailRow` 或 `None`，不回 ORM；由 `repository/__init__.py` 匯出                                                                                                                                               |
| Schemas     | `app/modules/task/schemas/detail.py` 的 `TaskDetailData`、`TaskViewerData`                                                       | 新增                       | 回應的 allowlist，明列欄位；繼承 `app/core/schemas.py` 的 `ResponseModel`（沿用）                                                                                                                                                                                                                       |
| 常數        | `app/modules/task/statuses.py` 新增公開的 `as_task_status(stored)`                                                               | 修改                       | 把 `service/listing.py` 私有的 `_status` 移過來成為公開函式，列表與詳情共用同一個「資料庫值 → `TaskStatus`」轉換；`stage_of`、`TaskStatus`、`AnnotationStage` 沿用                                                                                                                                      |
| Service     | `app/modules/task/service/listing.py`                                                                                            | 修改（只換呼叫）           | `_status` 改呼叫 `statuses.as_task_status`，行為不變                                                                                                                                                                                                                                                    |
| core        | `app/core/authz.py` 的 `require_permission`、`AccessGrant`、`Authorizer.task_cells`、`TaskCells.allows`、`get_authorizer`        | 沿用                       | 授權第 1–3 步與三個布林的判格；不改                                                                                                                                                                                                                                                                     |
| core        | `app/core/permissions.py` 的 `PermissionKey`、`TASK_ROLES`                                                                       | 沿用                       | 四個任務層鍵；`roles` 依 `TASK_ROLES` 的順序輸出                                                                                                                                                                                                                                                        |
| core        | `app/core/errors.py` 的 `NotFoundError`、`app/core/envelope.py` 的 `ok`、`app/core/schemas.py` 的 `ApiResponse`、`ErrorResponse` | 沿用                       | 錯誤與成功外層                                                                                                                                                                                                                                                                                          |
| Service     | `app/modules/task/service/memberships.py` 的 `TaskRoleReader`                                                                    | 沿用（間接）               | 授權第 2 步經 `app.state.task_membership_reader` 讀生效角色；service 不再讀一次，直接取 `AccessGrant.task_roles`                                                                                                                                                                                        |

**新增前搜過什麼**（[R1](../../../docs/development/rules/agent-rules.mdx#r1-先搜尋再新增)）：

- 讀一個未封存任務：`TaskRepository.find_for_archive` 只回 `id`、`status`（`ArchiveTarget`），語意是「封存沒更新到列時重讀」；改它的回傳型別會把封存與詳情綁在一起，所以加一個同類別的 `find_detail`，條件 `archived_at IS NULL` 與它相同。
- 呼叫者在一個任務的多個格：`Authorizer.task_cells` 加 `TaskCells.allows` 已是 `listTasks` 判 `canViewDetail` 的做法（`backend-modules.mdx` §一次判一頁任務的任務層格），規則與授權第 3 步同一個判格函式；不新增共用元件。一次讀多個鍵的版本（`task_cells_many`）要改 `app/core/`，本次不做，見 SD-2。
- 資料庫值轉 `TaskStatus`：`service/listing.py` 已有私有 `_status`；移到 `statuses.py` 共用，不另寫一份。
- 生效角色：`AccessGrant.task_roles` 已是第 2 步讀到的集合，不另呼叫 `TaskRoleReader`。

**跨模組取用**：沒有。本端點只碰 `task` 模組自己的 `task` 表與 `app/core/` 的授權；授權第 3 步讀的矩陣經 `app.state.permission_matrix_provider`（`admin` 模組實作的 `PermissionMatrixProvider`，`core` 定義介面），本模組不 import `admin`。**不新增 `ignore_imports`**。稽核：唯讀端點不寫稽核紀錄。權限檢查走 `app/core/` 的 dependency（[ADR-004 D6](../../../docs/development/adr/004-auth-and-security.mdx#d6-權限矩陣當授權輸入)）。表的歸屬與 `backend-modules.mdx` §預定模組與資料表歸屬一致（`task` 屬 `task`）。

### Class Diagram

```mermaid
classDiagram
  direction LR
  class get_task {
    <<router 新增>>
    +get_task(request Request, response Response, task_id UUID, grant AccessGrant, service TaskDetailService) ApiResponse~TaskDetailData~
  }
  class require_permission {
    <<core authz 沿用>>
    +require_permission(key PermissionKey, task_id_param str) Callable
  }
  class AccessGrant {
    <<core authz_types 沿用>>
    +principal Principal
    +key str
    +task_id UUID
    +task_roles frozenset~TaskRole~
    +effective_roles frozenset~str~
    +matrix_version int
  }
  class Authorizer {
    <<core authz 沿用>>
    +task_cells(key PermissionKey, db AsyncSession) TaskCells
  }
  class TaskCells {
    <<core authz 沿用>>
    +allows(roles frozenset~TaskRole~, acting_role TaskRole | None) bool
  }
  class TaskDetailService {
    <<service detail.py 新增>>
    -_db AsyncSession
    -_authorizer Authorizer
    -_tasks TaskRepository
    +get(grant AccessGrant) TaskDetailData
  }
  class get_task_detail_service {
    <<service 依賴工廠 新增>>
    +get_task_detail_service(db AsyncSession, authorizer Authorizer) TaskDetailService
  }
  class TaskRepository {
    <<repository listing.py 修改>>
    +find_detail(task_id UUID) TaskDetailRow | None
    +find_for_archive(task_id UUID) ArchiveTarget | None
  }
  class TaskDetailRow {
    <<repository dataclass 新增>>
    +id UUID
    +name str
    +status str
  }
  class as_task_status {
    <<statuses.py 修改：由 listing 的 _status 移來>>
    +as_task_status(stored str) TaskStatus
    +stage_of(status TaskStatus) AnnotationStage | None
  }
  class TaskDetailData {
    <<schema detail.py 新增>>
    +id UUID
    +name str
    +status TaskStatus
    +annotation_stage AnnotationStage | None
    +viewer TaskViewerData
  }
  class TaskViewerData {
    <<schema detail.py 新增>>
    +roles list~TaskRole~
    +can_edit_settings bool
    +can_manage_members bool
    +can_manage_lifecycle bool
  }
  class Task {
    <<model 沿用>>
    +id UUID
    +name str
    +status str
    +archived_at datetime | None
  }
  get_task ..> require_permission : Depends
  require_permission ..> AccessGrant : 回傳
  get_task --> TaskDetailService
  get_task_detail_service ..> TaskDetailService : 建構
  TaskDetailService --> TaskRepository
  TaskDetailService --> Authorizer
  Authorizer ..> TaskCells
  TaskDetailService ..> as_task_status
  TaskDetailService ..> TaskDetailData
  TaskDetailData *-- TaskViewerData
  TaskRepository ..> TaskDetailRow
  TaskRepository ..> Task
```

`Task` 只畫本次讀到的屬性；它與其他表的 FK 與多重性見 [ER 圖](/view/diagrams/architecture/database-schema.er)。

### 權限檢查點

授權的四段順序（[security-agent-rules S3](../../../docs/development/rules/security-agent-rules.mdx#s3-授權的四段順序)）在本端點的落點：

| 步     | 在哪裡                                                                        | 判什麼                                                                                                                                                                   | 不通過                                                                                                              |
| :----- | :---------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------ |
| 1      | `get_current_principal`（`require_permission` 的依賴）                        | 只認 httpOnly cookie 的 access token；帳號存在、啟用                                                                                                                     | `401 AUTH_REQUIRED`                                                                                                 |
| 2a     | 同上                                                                          | 系統角色；系統角色**不**隱含任務角色                                                                                                                                     | （不在本端點分支）                                                                                                  |
| 2b     | `require_permission` → `Authorizer.authorize` → `TaskRoleReader.active_roles` | 路徑 `taskId` 可轉 UUID；呼叫者在該任務有生效角色（`membership_status = 'active'` 且任務未封存）                                                                         | `404 NOT_FOUND`：格式錯、不存在、已封存、不是成員、邀請中、已停用、已移除、沒有任務角色的系統管理員，**同一個回應** |
| 3      | 同上，`task.detail.view` 對生效角色的聯集                                     | 至少一個生效角色的格「存的值為開而且在 PRD 上限內」，版本列存在、每個生效角色的格都有列                                                                                  | `403 PERMISSION_DENIED`：只有標記員角色（上限外，矩陣存成開也當關）、或專案負責人／審核員的格被關掉                 |
| 4      | 無附加條件                                                                    | 本端點不讀答案、不看歸屬或指派                                                                                                                                           | —                                                                                                                   |
| 回應內 | `TaskDetailService.get`                                                       | `task.detail.edit`、`task.members.manage`、`task.lifecycle.manage` 各以 `TaskCells.allows(grant.task_roles)` 算布林；同一個判格函式、含 PRD 上限與聯集；未啟用的鍵恆為否 | 不拒絕，只回 `false`                                                                                                |

**`404` 與 `403` 的分界**照規格 03-03 §誰進得來 第 1、4 條與 Q55：整個沒有生效角色的人看不出任務存在（`404`），角色仍在但被拒的人回 `403`。這正是授權第 2、3 步原有的語意，不必改後端（system-analysis §需求矛盾 第 1 列）。`403` 不帶任務名稱、角色或權限鍵；任務詳情的無權限面板要顯示的任務編號由前端從網址取得，不從回應取得。

### 欄位遮蔽與測試集答案隔離（Hard Rule 6）

- 回應是明列欄位的 allowlist：`id`、`name`、`status`、`annotationStage`、`viewer.roles`、`viewer.canEditSettings`、`viewer.canManageMembers`、`viewer.canManageLifecycle`。專案負責人與審核員看到相同的欄位集合，沒有依角色遮蔽的欄位；`viewer` 只描述呼叫者自己。
- 標記員（只有標記員角色）在第 3 步就被擋下，拿不到 `200`；同時是審核員或專案負責人的標記員拿得到，但回應本身沒有任何答案或答案衍生資料。
- 本端點不讀標記結果、標準答案、資料集或測試集辨識資訊，也不掛 `GroundTruthBarrier`（它只用在讀標準答案的操作）。`task` 模組沒有答案欄位。
- 不回：建立者、成員名單與別人的角色、封存資訊、設定內容（含輸出類型）、指引、抽樣筆數、資料隔離。概覽不顯示這些（規格 03-03 §概覽 第 6、31 條），`isolationEnabled` 尤其不回，避免畫面上出現「已隔離」那類徽章（S67）。

### 交易與 session

- 只讀：用 `get_db` 給的請求 async session，從授權到讀任務、讀格都是同一個 session，不 commit、不 rollback（交易由 `get_db` 的結束處理）；沒有背景工作，不用 worker 的 sync session（[B4](../../../docs/development/rules/backend-agent-rules.mdx#b4-交易的擁有層)）。
- 每個請求都從資料庫重讀成員身分與矩陣，不快取（S3）；回應帶 `Cache-Control: private, no-store`，HTTP 快取也不得留住。

### 標記階段的推導（不新增狀態轉換）

本次不改狀態機，沒有新的狀態轉換，所以不畫 `stateDiagram-v2`。`annotationStage` 沿用 `statuses.stage_of`：`draft` → `null`，`dry_run_in_progress`、`waiting_iaa_confirmation` → `dry_run`，`official_run_in_progress`、`completed` → `official_run`，與任務列表同一份判定。標頭的階段文字與概覽的四節點都由同一個 `status` 推得（03-03 §共用任務標頭 第 6 條、S15）；「· 第 N 回合」的回合數沒有資料來源，見 SD-1。

### 與前端的交接（給 ui-design 與 design.md）

這幾點是契約上的期待，前端的實作方式由 ui-design 與 design.md 定：

| 項目                   | 後端提供的                                                      | 前端要做的                                                                                                                                                                                                                                                                                                        |
| :--------------------- | :-------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 找不到與無權限         | `404 NOT_FOUND`、`403 PERMISSION_DENIED`，依錯誤碼分辨          | `getTask` 的查詢**不在視窗重新取得焦點時自動重抓**（07-03 §無權限的畫面 第 3 條，#721 移交），對 `403`、`404` 不自動重試；「這一頁已經開著」的判斷在前端（clarification Q6：這個工作頁籤自本次頁面載入以來曾成功顯示過這個任務）；找不到與無權限時麵包屑只留「任務管理」，網址上的任務編號只出現在說明文字（Q12） |
| 重新檢查權限           | 每次呼叫都重新判定，不快取                                      | 切回工作頁籤（07-02 §權限或資料失效）與頁內切分頁（S07）時重抓 `getTask`；一次呼叫約八個小查詢，見 SD-3                                                                                                                                                                                                           |
| 分頁列與載入中         | 角色與任務在同一次回應                                          | 知道角色前保留分頁列的高度、以骨架呈現，這一次回應回來才畫實際的分頁（clarification Q11）                                                                                                                                                                                                                         |
| 頁籤名稱               | `name`（任務只有一個名稱）                                      | 工作頁籤的對象名稱取它，不退回另一種語言（07-02 §頁籤的標題 註）                                                                                                                                                                                                                                                  |
| 狀態與階段的文字       | 只回 key                                                        | 文字來自前端語言檔，與任務列表同一組                                                                                                                                                                                                                                                                              |
| 推進按鈕               | `canManageLifecycle`（目前恆為 `false`，clarification Q5）      | 按鈕在原位但不可用，專案負責人的說明「推進操作尚未開放」（Q5）；條件清單與按下去的動作屬 #768                                                                                                                                                                                                                     |
| 成員管理分頁、條件清單 | `viewer.roles`                                                  | 分頁可見性跟著任務角色；按鈕跟著三個布林，在原位停用（clarification Q8）                                                                                                                                                                                                                                          |
| 建立後前往             | `createTask` 回的 `Location: /api/v1/tasks/{taskId}` 現在讀得到 | 24 小時內重送拿回已封存的任務時，`getTask` 回 `404`，顯示找不到（03-02-S203 的接續）                                                                                                                                                                                                                              |
| 重試                   | 每次呼叫都重新判定                                              | 「重試」重新讀取這一頁的所有資料（含 `getTask`），不重新整理瀏覽器（clarification Q16）                                                                                                                                                                                                                           |

## 關鍵情境

每張圖畫到 Router 回傳回應為止，不含畫面。授權依賴（`require_permission`）在 FastAPI 裡先於 handler 執行，所以圖上排在 Router 之前。

### Scenario: 專案負責人看得到六個分頁

（03-03-S01）後端負責的部分：專案負責人拿到 `200`，`viewer.roles` 含 `project_leader`，可做操作的布林依格而定。

```mermaid
sequenceDiagram
  participant Client
  participant Auth as require_permission（core）
  participant Router as get_task
  participant Service as TaskDetailService
  participant Repo as TaskRepository
  participant Z as Authorizer（core）
  participant DB as 資料庫
  Client->>Auth: GET /api/v1/tasks/{taskId}（access cookie）
  Auth->>DB: 第 1 步：帳號與狀態
  Auth->>DB: 第 2 步：active_roles(task_id, user_id)
  DB-->>Auth: {project_leader}
  Auth->>DB: 第 3 步：task.detail.view 的版本列與 project_leader 格
  DB-->>Auth: 開（上限內）
  Auth->>Router: AccessGrant（task_roles = {project_leader}）
  Router->>Service: get(grant)
  Service->>Repo: find_detail(task_id)
  Repo->>DB: SELECT id, name, status FROM task WHERE id = :id AND archived_at IS NULL
  DB-->>Repo: 一列
  Repo-->>Service: TaskDetailRow
  loop task.detail.edit、task.members.manage、task.lifecycle.manage
    Service->>Z: task_cells(key, db)
    alt 鍵未啟用（task.lifecycle.manage）
      Z-->>Service: 一律為否的 TaskCells（不讀矩陣）
    else 已啟用
      Z->>DB: 讀版本列與這個鍵的三格
      Z-->>Service: TaskCells
    end
    Service->>Service: TaskCells.allows({project_leader})
  end
  Service-->>Router: TaskDetailData（roles [project_leader]，canEditSettings、canManageMembers 依格；canManageLifecycle false）
  Router-->>Client: 200 envelope，Cache-Control: private, no-store
```

### Scenario: 審核員的概覽是唯讀

（03-03-S04，同時是 S02「審核員看不到成員管理」的後端部分）審核員拿到 `200`，三個布林都是 `false`：三個鍵的 PRD 上限都只有專案負責人，矩陣把審核員的格存成開也當關。

```mermaid
sequenceDiagram
  participant Client
  participant Auth as require_permission（core）
  participant Router as get_task
  participant Service as TaskDetailService
  participant Z as Authorizer（core）
  participant DB as 資料庫
  Client->>Auth: GET /api/v1/tasks/{taskId}
  Auth->>DB: 第 2 步
  DB-->>Auth: {reviewer}
  Auth->>DB: 第 3 步：task.detail.view 的 reviewer 格
  alt reviewer 格被關掉、缺列或版本列缺漏
    Auth-->>Client: 403 PERMISSION_DENIED
  else 開（上限內）
    Auth->>Router: AccessGrant（task_roles = {reviewer}）
    Router->>Service: get(grant)
    Service->>DB: find_detail（同上）
    loop 三個可做操作的鍵
      Service->>Z: task_cells(key, db)
      Service->>Service: allows({reviewer}) → false（reviewer 在上限外）
    end
    Service-->>Router: TaskDetailData（roles [reviewer]，三個布林皆 false）
    Router-->>Client: 200 envelope
  end
```

### Scenario: 同一人有多個角色取聯集

（03-03-S08；06-02-S44「任務頁面取聯集」在真實入口驗的就是這張）第 3 步與三個布林都對生效角色取聯集。

```mermaid
sequenceDiagram
  participant Client
  participant Auth as require_permission（core）
  participant Router as get_task
  participant Service as TaskDetailService
  participant Z as Authorizer（core）
  participant DB as 資料庫
  Client->>Auth: GET /api/v1/tasks/{taskId}
  Auth->>DB: 第 2 步
  DB-->>Auth: {project_leader, reviewer}
  Auth->>DB: 第 3 步：兩個角色的 task.detail.view 格
  alt 兩格都不通過
    Auth-->>Client: 403 PERMISSION_DENIED
  else 至少一格開而且在上限內
    Auth->>Router: AccessGrant（task_roles = {project_leader, reviewer}）
    Router->>Service: get(grant)
    Service->>DB: find_detail
    loop 三個可做操作的鍵
      Service->>Z: task_cells(key, db)
      Service->>Service: allows({project_leader, reviewer})：任一角色通過即為 true
    end
    Service-->>Router: TaskDetailData（roles [project_leader, reviewer]）
    Router-->>Client: 200 envelope
  end
```

### Scenario: 標記員被帶回任務列表

（03-03-S05；06-02-S81「存檔被改壞時授權仍把上限外的格當關」是同一條路徑：標記員的格存成開，仍因 PRD 上限外而當關）後端回 `403`，帶回任務列表由前端做。

```mermaid
sequenceDiagram
  participant Client
  participant Auth as require_permission（core）
  participant Router as get_task
  participant DB as 資料庫
  Client->>Auth: GET /api/v1/tasks/{taskId}
  Auth->>DB: 第 2 步
  DB-->>Auth: {annotator}
  Auth->>DB: 第 3 步：task.detail.view 的 annotator 格
  DB-->>Auth: 存的值（開或關）
  Auth->>Auth: 與 PRD 上限取交集：annotator 在上限外 → 關
  Auth-->>Client: 403 PERMISSION_DENIED（不帶任務名稱、角色或權限鍵）
  Note over Router: handler 不執行，不讀任務
```

### Scenario: 權限被撤銷時留在本頁

（03-03-S07）頁面已開著，切到另一個分頁時前端重抓 `getTask`。後端不知道「頁面是否已開著」，只依當下的角色回應；留在本頁或換成找不到由前端依錯誤碼決定。

```mermaid
sequenceDiagram
  participant Client
  participant Auth as require_permission（core）
  participant Router as get_task
  participant DB as 資料庫
  Note over Client: 之前已拿過 200（審核員）
  Client->>Auth: GET /api/v1/tasks/{taskId}（頁內切分頁時重抓）
  Auth->>DB: 第 2 步：重讀生效角色（不快取）
  alt 只剩標記員角色，或角色那一格被關掉
    DB-->>Auth: {annotator}（或 {reviewer} 而格關閉）
    Auth-->>Client: 403 PERMISSION_DENIED → 前端留在本頁顯示無權限面板
  else 整個被移出或停用
    DB-->>Auth: 空集合
    Auth-->>Client: 404 NOT_FOUND → 前端換成找不到任務
  else 角色仍在且格通過
    Auth->>Router: AccessGrant
    Router-->>Client: 200 envelope
  end
```

### Scenario: 沒有任務角色的系統管理員進不來

（03-03-S06；同一條路徑也是 06-02-S42「授權要過資源條件」與 03-03-S54「專案負責人被移出後重新整理」的後端部分：系統角色或過去的角色都不讓沒有生效角色的人看到任務）

```mermaid
sequenceDiagram
  participant Client
  participant Auth as require_permission（core）
  participant Router as get_task
  participant DB as 資料庫
  Client->>Auth: GET /api/v1/tasks/{taskId}（系統管理員）
  Auth->>DB: 第 1 步：帳號啟用，role = super_admin
  Auth->>DB: 第 2 步：active_roles(task_id, user_id)
  DB-->>Auth: 空集合（系統角色不隱含任務角色）
  Auth-->>Client: 404 NOT_FOUND（與任務不存在同一個回應）
  Note over Router: handler 不執行，不讀任務、不讀矩陣
```

### Scenario: 任務不存在時標頭不顯示名稱

（03-03-S14；03-01-S64「舊連結開已封存任務顯示找不到」與 03-02 的「24 小時內重送拿回已封存任務」走同一條路徑）`404` 不帶任何任務資料，前端因此沒有名稱可顯示。

```mermaid
sequenceDiagram
  participant Client
  participant Auth as require_permission（core）
  participant Router as get_task
  participant Service as TaskDetailService
  participant Repo as TaskRepository
  participant DB as 資料庫
  Client->>Auth: GET /api/v1/tasks/{taskId}
  alt taskId 不是 UUID
    Auth-->>Client: 404 NOT_FOUND（路徑參數轉換時就擋下，不查資料庫）
  else 任務不存在或已封存
    Auth->>DB: 第 2 步：active_membership 含「任務未封存」的 EXISTS
    DB-->>Auth: 空集合
    Auth-->>Client: 404 NOT_FOUND
  else 授權通過之後、讀任務之前才被封存
    Auth->>Router: AccessGrant
    Router->>Service: get(grant)
    Service->>Repo: find_detail(task_id)
    Repo->>DB: SELECT … WHERE archived_at IS NULL
    DB-->>Repo: 零列
    Repo-->>Service: None
    Service-->>Client: 404 NOT_FOUND（丟 NotFoundError，經錯誤外層）
  end
```

讀任務或讀格失敗（資料庫錯誤）時原樣往上傳，由 `UnhandledExceptionMiddleware` 回 `500 INTERNAL_ERROR`，不把布林當成 `false` 回 `200`；語言協商失敗回 `406 NOT_ACCEPTABLE`；非 `GET` 回 `405 METHOD_NOT_ALLOWED`。這三種是共用行為，不另畫圖。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`

| 節              | 異動     | 摘要                                                                                                                                   |
| :-------------- | :------- | :------------------------------------------------------------------------------------------------------------------------------------- |
| §task 開頭段    | 修改     | 端點清單加上 03-03 任務詳情的一個端點                                                                                                  |
| §task 分層表    | 修改     | Router、Repository、Schemas 三列加上任務詳情的 `get_task`、`find_detail`、`schemas/detail.py`                                          |
| §03-03 任務詳情 | 新增     | 端點、進得來的人（`404`／`403`）、授權之後才讀任務、三個布林的算法、不回的東西、依賴；分層表、Class 圖與主要 Sequence 圖「讀任務詳情」 |
| §已知限制       | 修改     | 「還沒有任何正式端點掛任務層的鍵」改成只有 `getTask` 掛 `task.detail.view`、沒有第 4 步條件                                            |
| §決策紀錄       | 新增一列 | 2026-12-16 規劃列，待實作後依程式校正                                                                                                  |

`backend-modules.mdx` 的 §後端基礎建設 不變：本次不動 `app/core/`。`statuses.as_task_status` 與 `OPENAPI_TAGS` 的說明改字屬實作細節，落地後由 `backend-developer` 依程式校正 §task 分層表的「常數」列。

## 資料模型異動

本次無資料模型異動。`getTask` 只讀既有的 `task` 表（`id`、`name`、`status`、`archived_at`）與授權已讀的 `task_membership`；沒有 migration。字典 `docs/diagrams/architecture/data-table-dictionary.mdx` 與 ER `database-schema.er.json` 都不動。

概覽之後要讀的資料在字典裡已有候選表，由產生它們的功能建立，不在本次：試標回合與試標輪是 `task_trial_round`、`task_run_cycle`（#768）；資料集總筆數來自資料集綁定（#737）；IAA 由 05-02 分析詳情提供。

## 共用元件

本次無共用元件異動（不新增、不修改 `backend/app/core/`）。

## 移交進來的非 Scenario 工作

| 工作                                                              | 後端是否受影響 | 說明                                                                                                                                      |
| :---------------------------------------------------------------- | :------------- | :---------------------------------------------------------------------------------------------------------------------------------------- |
| 主規格 `workspace-tabs` 的頁籤名稱改成任務的單一名稱（#730 移交） | 否             | 前端與 spec delta；`getTask` 的 `name` 就是那個單一名稱                                                                                   |
| 06-02-S64「Seeder 管理員不可被移除」補完整驗證的測試              | 否（只加測試） | 既有的 `ACCOUNT_SEEDER_PROTECTED`（`updateUser`、`updateAccountStatus`、`deleteUser`）已擋下三種操作；本次不改端點，測試清單由 tasks 列出 |

## clarification 定案的落點

system-analysis 的待決 1–14 與本設計的 SD-1、SD-4 都已在 clarification 定案（`clarification.md` Q1–Q16），下表是每題在後端設計上的落點。

| Q   | 主題                           | 定案（摘要）                                               | 後端的落點                                                                   |
| :-- | :----------------------------- | :--------------------------------------------------------- | :--------------------------------------------------------------------------- |
| Q1  | S331–S335 是否納入             | 納入，S333、S335 只驗外殼與網址                            | 不影響後端：`getTask` 不因這五列多欄位                                       |
| Q2  | 要別的分頁內容才驗得完的列     | 本單只驗外殼與網址規則                                     | 不影響後端                                                                   |
| Q3  | 未落地的五個分頁               | 分頁列完整顯示，內容區一句暫時說明                         | 後端不提供分頁內容端點；分頁列只靠 `viewer.roles`                            |
| Q4  | 概覽沒有資料來源的欄位（SD-1） | 如實顯示 `—`、不畫回合列；`getTask` 不放恆為 null 的欄位   | `getTask` 不帶回合、IAA、資料集總筆數；不新建資料；#768、#737 以新增欄位補上 |
| Q5  | 下一步卡片（SD-4）             | 推進按鈕在原位停用，說明「推進操作尚未開放」               | `canManageLifecycle` 恆為 `false`（鍵未啟用）；不提供條件清單                |
| Q6  | 「這一頁已經開著」             | 這個頁籤自本次載入以來曾成功顯示過這個任務                 | 後端無狀態，每次只回 `200`／`403`／`404`；判斷在前端                         |
| Q7  | 被送回列表時的頁籤             | 不保留任務詳情頁籤，依 07-02 去重                          | 不影響後端                                                                   |
| Q8  | 專案負責人那幾格被關掉         | 分頁跟角色，按鈕跟權限格、在原位停用                       | `viewer.roles` 決定分頁可見性，三個布林決定按鈕                              |
| Q9  | S69 與上一頁規則               | 以 07-02 為準                                              | 不影響後端                                                                   |
| Q10 | 最新 IAA 沒有值                | 顯示 `—`                                                   | 不影響本單後端（IAA 沒有來源）                                               |
| Q11 | 第一次載入的分頁列             | 知道角色前保留高度、骨架                                   | 角色與任務在同一次回應                                                       |
| Q12 | 找不到與無權限時的標頭         | 標題「任務詳情」、麵包屑只留「任務管理」，編號只在說明文字 | `403`、`404` 不帶任何任務資料                                                |
| Q13 | 07-02-S64 小標籤               | 本單只驗三種                                               | 不影響後端；階段由網址帶入                                                   |
| Q14 | 文案                           | 照 ui-design 文案表                                        | 後端只回 key 與布林，文案全在前端語言檔                                      |
| Q15 | 停用字色與字級                 | 前端 token                                                 | 不影響後端                                                                   |
| Q16 | 「重試」的意思                 | 重新讀取這一頁的所有資料，不重新整理瀏覽器                 | `getTask` 每次都重新判定，重讀即可得到當下的角色與權限                       |

## 技術待決問題

以下是本設計提出的項目；SD-1、SD-4 已由 clarification Q4、Q5 定案，其餘是設計上的取捨，記下理由。

| #    | 問題                                                                                                                                                                                                                                                                                                | 建議                                                                                                                                                                                                                                                      | 狀態                           |
| :--- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------- |
| SD-1 | 概覽的「目前回合」「最新 IAA」「已用試標」「正式標記池」、樣本池分配與試標回合表，以及標頭的「· 第 N 回合」，都還沒有資料來源。契約要先放恆為 `null`／空陣列的欄位，還是不放？（來源：規格 03-03 §概覽 第 8–13、23–34 條、§資料欄位；sa 待決 4、10；api-agent-rules A10「新增欄位不是破壞性變更」） | **不放**。回應只帶有資料來源的欄位；概覽與標頭由前端以「沒有值」呈現（`—`、只顯示可得的部分、回合表沒有列）。由 #768、#737 以新增欄位加入，不是破壞性變更；先放恆為 `null` 的欄位會讓本單替 #768 定下回合列的形狀與結果欄的列舉，之後要改就變成破壞性變更 | 已定（clarification Q4：不放） |
| SD-2 | 三個可做操作的布林各呼叫一次 `Authorizer.task_cells`，與第 3 步的矩陣讀取分開；兩次讀取之間有人存了新矩陣時，布林與進得來的判定可能依據不同版本                                                                                                                                                     | 接受：每次請求都重新判定，下一次呼叫就一致；要一次讀多個鍵得改 `app/core/`（新增 `task_cells_many`），等有第二個需要多鍵的呼叫端再做（R4）                                                                                                                | 已定（設計取捨）               |
| SD-3 | 頁內切分頁與切回頁籤都重抓 `getTask`，一次約八個小查詢（第 1 步帳號、第 2 步成員、第 3 步版本列與格、讀任務、兩個已啟用鍵各讀版本列與格）                                                                                                                                                           | 接受：都是主鍵或索引查詢；`listTasks` 一頁的成本相近。之後若量測到負擔再加 SD-2 的多鍵讀取                                                                                                                                                                | 已定（設計取捨）               |
| SD-4 | `task.lifecycle.manage` 在 `core.permissions` 仍是未啟用的鍵，所以專案負責人的 `canManageLifecycle` 在 #768 啟用它之前恆為 `false`。專案負責人看到的推進按鈕會停用，但不是因為「只有專案負責人能操作」（來源：sa 待決 5、14；規格 03-03 §概覽 第 18、21 條）                                        | 本單照實回 `false`，按鈕在原位但不可用，滿足「不得可按但沒反應」；專案負責人看到的停用說明不得沿用審核員那一句，定為「推進操作尚未開放」（前端語言檔）；#768 啟用這個鍵時不必改本契約                                                                     | 已定（clarification Q5）       |
| SD-5 | `router.py` 加上 `get_task` 後接近 B11 的檔案行數上限                                                                                                                                                                                                                                               | 實作時以 `test_size_limits.py` 檢查；超過時比照 `account` 把 router 改成套件（`router/__init__.py` 組裝），不改任何路徑或 operationId                                                                                                                     | 已定（實作時處理）             |
