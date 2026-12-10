# System Design

本次是共用基礎建設（#1019），沒有新端點，也沒有畫面。後端多了兩件事：

- **任務成員身分有了真實來源**：
  - 新增業務模組 `task`，落地 `task`（第一批九欄）、`task_config_version`、`task_membership` 三張表。
  - 以 `TaskRoleReader` 實作 `app/core/authz.py` 既有的 `TaskMembershipReader`，由 `create_app` 放進 `app.state.task_membership_reader`。
  - 授權第 2 步原本沒有來源，任務範圍的操作一律以 `RuntimeError`（`500`）失敗；接上之後改讀資料庫。
- **任務層權限格可以「不拒絕、只回報」**：
  - `app/core/authz.py` 加 `Authorizer.task_cells(key, db)` 與 `TaskCells.allows(roles, acting_role=None)`。
  - 呼叫端用已讀出的生效角色判格，一頁多個任務只讀一次矩陣，對應 #730 system-design 的 T9 與 clarification D27。

範圍與邊界以 `system-analysis.md` 為準。三件已定案的事照定案：

- 模組內分層：程式放 `app/modules/task/`。
- 成功回應包一層 envelope、路徑前綴 `/api/v1`：本次沒有端點，這兩項沒有落點。

程式位置照 sa 待決 6 的提案讀法：判定與讀取介面在 `app/core/`，讀取的實作在 `task` 模組，於 `app/main.py` 接上。這個讀法照的是 ADR-004 D6 與 architecture §授權四步 末段，見最後一節。

sa 的 10 條待決不在這裡定案。設計裡隨待決而變的地方，都標出待決編號與各讀法的差異。

## 元件清單

| 層             | 元件（檔案）                                                                                                                                                                                                         | 職責                                                                                                                                                                                                                                                       | 新增／沿用                    |
| :------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------- |
| 入口（測試）   | 授權探測路由（`backend/tests/authz_probe.py`）                                                                                                                                                                       | 本次沒有業務端點，任務範圍授權的整合測試經它走 `require_permission`；正式端點由 #730 起的功能單加                                                                                                                                                          | 沿用                          |
| Router         | `app/modules/task/router.py`                                                                                                                                                                                         | 只有模組說明：沒有端點、不掛進 `/api/v1`。分層契約 `Module layers` 要求每個模組都有 router，所以保留這個檔                                                                                                                                                 | 新增（空）                    |
| Service        | `TaskRoleReader`、`MAX_TASK_IDS`（`app/modules/task/service/memberships.py`，由 `service/__init__.py` 匯出）                                                                                                         | `active_roles(db, task_id, user_id)` 實作 `core.authz.TaskMembershipReader`；`active_roles_by_task(db, task_ids, user_id)` 一次讀一批（至多 100 個）。兩個方法走同一個查詢，只讀、不快取、不 commit；物件沒有狀態，一個實例放在 `app.state` 給所有請求共用 | 新增                          |
| Repository     | `TaskMembershipRepository`、模組層函式 `active_membership(user_id)`（`app/modules/task/repository.py`）                                                                                                              | 以一個 `SELECT` 讀生效角色列。有效成員的 SQL 條件只寫在 `active_membership` 一處，#730 篩「自己參與的任務」時也用它；不 commit；資料庫裡不是三種任務角色之一的值不回                                                                                       | 新增                          |
| Model          | `Task`、`TaskConfigVersion`、`TaskMembership`（`app/modules/task/models/` 套件的 `tasks.py`、`config_versions.py`、`memberships.py`）                                                                                | 三張表的 ORM 對映。`Task` 只有第一批九欄；指向當前設定版本的延後複合 FK 設 `use_alter=True`；`config_payload` 用 `JSON().with_variant(JSONB(), "postgresql")`                                                                                              | 新增                          |
| 常數           | `TaskStatus`、`TASK_STATUSES`（`app/modules/task/statuses.py`）                                                                                                                                                      | 五個任務狀態的 key，`task.status` 的 CHECK 由它推出；#730 之後在同一檔加名稱與 `stage_of`                                                                                                                                                                  | 新增                          |
| 常數           | `MembershipStatus`、`MEMBERSHIP_STATUSES`（`models/memberships.py`）                                                                                                                                                 | 成員狀態的允許值，`membership_status` 的 CHECK 由它推出；允許值依 sa 待決 2                                                                                                                                                                                | 新增                          |
| Schema         | `app/modules/task/schemas.py`                                                                                                                                                                                        | 只有模組說明（理由同 router）                                                                                                                                                                                                                              | 新增（空）                    |
| 授權（core）   | `TaskCells`、`Authorizer.task_cells`（`app/core/authz.py`）                                                                                                                                                          | 任務層格的回報：讀一次某個鍵在三個任務角色的格，再用已讀出的生效角色判斷；與第 3 步共用同一個私有判格函式                                                                                                                                                  | 新增（擴充既有檔）            |
| 授權（core）   | `Authorizer.authorize`、`allows_system_role`、`check_conditions`、`require_permission`、`get_authorizer`、`AccessGrant`、`TaskMembershipReader`、`PermissionMatrixProvider`、`MatrixLookup`、`PermissionDeniedError` | 授權第 2b、3、4 步，行為不變；第 2b 步改由真實來源提供資料。`_require_cell` 與 `allows_system_role` 改呼叫共用的判格函式，結果不變                                                                                                                         | 沿用（內部重構一處）          |
| 權限（core）   | `TaskRole`、`TASK_ROLES`、`PermissionKey`、`PERMISSION_REGISTRY`（`app/core/permissions.py`）                                                                                                                        | 任務角色的值（也是 `task_role` CHECK 的值）、白名單、層級與是否啟用                                                                                                                                                                                        | 沿用                          |
| 矩陣（admin）  | `AdminPermissionMatrixProvider`                                                                                                                                                                                      | `task_cells` 以三個任務角色呼叫它的 `lookup`；不改                                                                                                                                                                                                         | 沿用                          |
| 組裝           | `create_app`（`app/main.py`）                                                                                                                                                                                        | `app.state.task_membership_reader = TaskRoleReader()`；docstring 拿掉「沒有實作者」的說明                                                                                                                                                                  | 修改                          |
| 資料庫（core） | `Base`、`NAMING_CONVENTION`、`UtcDateTime`、`utc_now`、`get_db`                                                                                                                                                      | model 基底、約束命名、UTC 時間欄、請求的 `AsyncSession`                                                                                                                                                                                                    | 沿用                          |
| Migration      | `backend/alembic/versions/<日期>_<revision>_create_task_tables.py`                                                                                                                                                   | 建三張表與延後複合 FK，可還原；接在實作當時的 head，目前是 `504d4e0682a9`                                                                                                                                                                                  | 新增（`dba`）                 |
| 測試輔助       | `tests/factories/tasks.py`（`add_task`、`add_membership`）                                                                                                                                                           | 以 ORM 在同一個交易寫任務與第一份設定，另寫成員資格                                                                                                                                                                                                        | 新增                          |
| 測試輔助       | `tests/support/authz.py` 的 `FakeTaskMembershipReader`、`FakePermissionMatrixProvider`                                                                                                                               | `Authorizer` 的單元測試繼續用；任務範圍的整合測試改用真實資料（T8）                                                                                                                                                                                        | 沿用（Protocol 不變，不必改） |

**沿用的 `app/core/` 元件**（依 `backend-modules.mdx` §`core/` 各模組）：

- 授權：`get_current_principal`（第 1、2 步）、`require_permission`、`Authorizer`、`AccessGrant`。
- 兩個 Protocol：`TaskMembershipReader`、`PermissionMatrixProvider`，以及 `MatrixLookup`。
- 錯誤：`PermissionDeniedError`、`NotFoundError`。
- 白名單：`permissions.py` 的 `PERMISSION_REGISTRY`、`TASK_ROLES`。
- 資料庫：`db.py` 的 `Base`、`NAMING_CONVENTION`、`UtcDateTime`、`get_db`，以及 `clock.py` 的 `utc_now`。

**新增共用元件搜過什麼**（[agent-rules R1](../../../docs/development/rules/agent-rules.mdx#r1-先搜尋再新增)）：

- `app/core/authz.py`：沒有任務層的回報。
  - `allows_system_role` 只回報一個系統角色在平台層的一格；`_require_cell` 是第 3 步的拒絕版；`MatrixLookup` 是一次讀取的結果。
  - `TaskCells` 不另寫一套規則：`allows` 與 `_require_cell`、`allows_system_role` 呼叫同一個私有判格函式；讀矩陣沿用 `PermissionMatrixProvider.lookup`，`admin` 不改。
- `app/core/` 其他檔：沒有適合放任務層回報的地方。§`core/` 各模組 寫明「有就擴充、沒有才新開檔案」，所以放進既有的 `authz.py`，不新開檔。
- `app/modules/`：沒有任何成員資格或任務的查詢，因為 `task` 模組還不存在。
  - `account` 的 `actor_names` 是「一次讀一批、上限 100、超過丟 `ValueError`、空集合不查詢」的前例，`active_roles_by_task` 照它的形狀。
- `tests/`：`FakeTaskMembershipReader` 是測試替身，不能搬進 `app/`；`tests/factories/` 只有 `accounts.py`，沒有任務的工廠。

**用到別的模組時的取用方式**（[ADR-003 D12](../../../docs/development/adr/003-backend-architecture.mdx#d12-跨模組呼叫只走-service-對-service-的公開函式)、[D13](../../../docs/development/adr/003-backend-architecture.mdx#d13-稽核紀錄的-model-與寫入函式放在-core)、[D14](../../../docs/development/adr/003-backend-architecture.mdx#d14-後端業務模組的切分)、[ADR-004 D6](../../../docs/development/adr/004-auth-and-security.mdx#d6-權限矩陣當授權輸入)）：

- 三張表依 `backend-modules.mdx` §預定模組與資料表歸屬 歸 `task`。
- `task` 不 import 其他業務模組；`users` 只以資料庫層的 FK 參照，不 import `account`。沒有新的 `ignore_imports`。
- 任務角色由 `core` 經 Protocol 取得、`app.main` 組裝，契約 `Core does not depend on modules` 不變；矩陣仍經 `admin` 實作的 Protocol。
- 本次只讀，不寫稽核紀錄；權限檢查走 `app/core/` 的 `require_permission` 與 `Authorizer`。
- 之後 `task` 以外的模組（`dashboard`、`dataset`）要一次讀多個任務的生效角色時，呼叫 `task` service 的 `TaskRoleReader.active_roles_by_task`，各加一條 `ignore_imports`（`backend-modules.mdx` §預期的跨模組呼叫 第 3、5 列）。本次沒有這種呼叫端，不加。

## 分層與類別

本次沒有業務 Router。任務範圍授權的請求在測試由授權探測路由進來：

- 路徑：探測路由 → `require_permission` → `Authorizer` → `TaskRoleReader`（service）→ `TaskMembershipRepository` → `TaskMembership`。
- Router 不碰 repository；`core` 只認 Protocol。

Model 只畫屬性。三張表之間與指向 `users` 的 FK、多重性，以[候選資料表 ER 圖](../../../docs/diagrams/architecture/database-schema.er.json)與字典為準，這裡不重畫。

```mermaid
classDiagram
  direction LR
  class AuthzProbeRouter {
    <<tests 授權探測路由 沿用>>
    +task_probe(grant AccessGrant) ApiResponse~GrantData~
  }
  class create_app {
    <<app.main 修改>>
    +create_app(settings Settings | None) FastAPI
  }
  class require_permission {
    <<core.authz 沿用>>
    +require_permission(key PermissionKey, task_id_param str | None, acting_role_param str | None, conditions Sequence~AccessCondition~) Callable
  }
  class Authorizer {
    <<core.authz 修改>>
    +authorize(principal Principal, key PermissionKey, db AsyncSession, task_id UUID | None, acting_role TaskRole | None, conditions Sequence~AccessCondition~) AccessGrant
    +allows_system_role(key PermissionKey, role str, db AsyncSession) bool
    +task_cells(key PermissionKey, db AsyncSession) TaskCells
    +check_conditions(grant AccessGrant, conditions Sequence~AccessCondition~, db AsyncSession) None
  }
  class TaskCells {
    <<core.authz 新增 frozen>>
    +key PermissionKey
    +version int | None
    +cells Mapping~str, bool~
    +allows(roles frozenset~TaskRole~, acting_role TaskRole | None) bool
  }
  class TaskMembershipReader {
    <<Protocol core.authz 沿用>>
    +active_roles(db AsyncSession, task_id UUID, user_id UUID) frozenset~TaskRole~
  }
  class PermissionMatrixProvider {
    <<Protocol core.authz 沿用>>
    +lookup(db AsyncSession, layer PermissionLayer, key PermissionKey, role_keys frozenset~str~) MatrixLookup
  }
  class AdminPermissionMatrixProvider {
    <<admin.service 沿用>>
  }
  class TaskRoleReader {
    <<task.service 新增>>
    +active_roles(db AsyncSession, task_id UUID, user_id UUID) frozenset~TaskRole~
    +active_roles_by_task(db AsyncSession, task_ids Collection~UUID~, user_id UUID) Mapping~UUID, frozenset~
  }
  class TaskMembershipRepository {
    <<task.repository 新增>>
    +active_role_rows(task_ids Collection~UUID~, user_id UUID) list~tuple~
  }
  class active_membership {
    <<task.repository 模組層函式 新增>>
    +active_membership(user_id UUID) ColumnElement~bool~
  }
  class Task {
    <<task.models 新增>>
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
    <<task.models 新增>>
    +id UUID
    +task_id UUID
    +version_no int
    +config_payload dict
    +content_digest str
    +created_at datetime
  }
  class TaskMembership {
    <<task.models 新增>>
    +id UUID
    +task_id UUID
    +user_id UUID
    +task_role str
    +membership_status str
    +last_activity_at datetime | None
    +created_at datetime
    +updated_at datetime
  }
  class TaskStatuses {
    <<task.statuses 新增>>
    +TaskStatus Literal
    +TASK_STATUSES tuple~TaskStatus~
  }
  AuthzProbeRouter ..> require_permission : Depends(task_id_param=taskId)
  require_permission --> Authorizer : get_authorizer
  Authorizer --> TaskMembershipReader : 第 2b 步
  Authorizer --> PermissionMatrixProvider : 第 3 步與 task_cells
  Authorizer ..> TaskCells : task_cells 回傳
  create_app ..> TaskRoleReader : app.state.task_membership_reader
  create_app ..> AdminPermissionMatrixProvider : app.state.permission_matrix_provider
  TaskRoleReader ..|> TaskMembershipReader
  AdminPermissionMatrixProvider ..|> PermissionMatrixProvider
  TaskRoleReader --> TaskMembershipRepository
  TaskMembershipRepository ..> active_membership
  TaskMembershipRepository ..> TaskMembership
  Task ..> TaskStatuses : status 的 CHECK
```

`TaskCells.allows` 的 `acting_role` 是 keyword-only、預設 `None`；`require_permission` 的三個參數也是 keyword-only（圖上省略 `*`，因為 Mermaid 把它當成抽象方法的標記）。

職責分層與目錄（`app/modules/task/`）：

| 層         | 檔案                                                                                           | 說明                                                                                         |
| :--------- | :--------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------- |
| Router     | `router.py`                                                                                    | 只有模組說明；#730 加第一批端點與 `include_router(tags=["task"])`                            |
| Service    | `service/`（套件）：`__init__.py`、`memberships.py`                                            | 呼叫端只從 `service/__init__.py` import；#730 再加 `listing.py`、`archiving.py`、`search.py` |
| Repository | `repository.py`                                                                                | `TaskMembershipRepository`、`active_membership`；#730 加 `TaskRepository`，超過 400 行改套件 |
| Models     | `models/`（套件）：`tasks.py`、`config_versions.py`、`memberships.py`，`__init__.py` re-export | Alembic 的 `env.py` 自動載入 `app.modules.<module>.models`，不必改                           |
| Schemas    | `schemas.py`                                                                                   | 只有模組說明                                                                                 |
| 常數       | `statuses.py`                                                                                  | 五個任務狀態的 key                                                                           |

## 關鍵情境

本次沒有實作任何規格頁，所以沒有可對的規格書驗收標準列（sa §範圍）。Scenario 名稱的定法：

- 行為延續 `openspec/specs/permission-authorization/` 既有 Scenario 的，沿用原名。
- 新行為的名稱由本文提出，planner 寫 specs 時照用；名稱若改，兩邊一起改。

每張圖畫到後端回傳為止。走 `require_permission` 的情境，Router 是測試的授權探測路由。一頁回報的情境沒有 Router，畫到回傳給呼叫端的 service 為止，第一個呼叫端是 #730 的任務列表。

| Scenario                                     | 所屬 Requirement（planner 定）                               | 名稱 | 圖                                                                                                                           |
| :------------------------------------------- | :----------------------------------------------------------- | :--- | :--------------------------------------------------------------------------------------------------------------------------- |
| 任務頁面取聯集                               | 任務頁面取生效角色的允許聯集（既有）                         | 沿用 | 有；「工作區只依作用角色」「網址參數不能建立身分」走同一條路，只多一個作用角色參數                                           |
| 失效的成員身分被拒絕                         | 任務範圍的操作要有生效中的任務成員身分（既有，改成真實資料） | 沿用 | 有；「系統管理員沒有任務角色時拿不到任務層的鍵」「換成另一個任務被拒絕」是同一條路                                           |
| 任務層的格關掉後下一次操作被拒               | 矩陣版本不存在或用到的格缺列就拒絕、聯集（既有）             | 新   | 有；「聯集裡每個角色的格都關時拒絕」、任務範圍的「用到的格缺列時拒絕」「待啟用的鍵按認不得的鍵拒絕」同路                     |
| 一頁任務各自回報看不看得了詳情               | 回報某個帳號在一批任務的任務層格開關（新）                   | 新   | 有；「沒有生效成員身分的任務回報為否」「任務層的格缺列或矩陣版本不存在時回報為否」「一頁任務只讀一次成員身分與一次矩陣」同路 |
| 讀不到成員身分或矩陣時請求失敗而不是回報為否 | 同上（新；依 sa 待決 5 的提案）                              | 新   | 有                                                                                                                           |
| 三張表在兩種資料庫都能升級也能還原           | `database-migration` 的新 Requirement                        | 新   | 有                                                                                                                           |
| 任務與第一份設定要在同一個交易寫完           | 同上                                                         | 新   | 有                                                                                                                           |

### Scenario: 任務頁面取聯集

某人在任務 T 同時是審核員與標記員，呼叫需要 `task.detail.view` 的任務 T 範圍操作。審核員那一格開、標記員那一格關，所以操作成功。

```mermaid
sequenceDiagram
  participant Client
  participant Auth as get_current_principal
  participant Perm as require_permission(task.detail.view, taskId)
  participant Authz as Authorizer
  participant Reader as TaskRoleReader
  participant Repo as TaskMembershipRepository
  participant Matrix as AdminPermissionMatrixProvider
  participant Router as 授權探測路由（測試）
  participant DB

  Client->>Auth: GET /api/v1/authz-probe/tasks/{taskId}/task-task-detail-view（cookie）
  alt 沒有有效登入狀態，或帳號已停用
    Auth-->>Client: 401 AUTH_REQUIRED
  else 登入有效
    Auth->>Perm: Principal（系統角色取自資料庫，不看 JWT 的 role）
    Perm->>Perm: 路徑的 taskId 轉成 UUID
    alt 轉不了 UUID
      Perm-->>Client: 404 NOT_FOUND（不是 422）
    else 是 UUID
      Perm->>Authz: authorize(principal, task.detail.view, db, task_id)
      Authz->>Reader: active_roles(db, task_id, user_id)
      Reader->>Repo: active_role_rows({task_id}, user_id)
      Repo->>DB: SELECT task_id, task_role FROM task_membership WHERE user_id = :user AND task_id IN (:tasks) AND membership_status = 'active'
      DB-->>Repo: reviewer、annotator 兩列
      Reader-->>Authz: {reviewer, annotator}
      Authz->>Matrix: lookup(db, task, task.detail.view, {reviewer, annotator})
      Matrix->>DB: 讀版本列與這兩格（只讀，不快取）
      Matrix-->>Authz: version 為 1，reviewer 開、annotator 關
      Authz->>Authz: 兩格都在、至少一格開，所以通過；這條路由沒有附加條件
      Authz-->>Perm: AccessGrant（task_roles、effective_roles、matrix_version）
      Perm->>Router: grant
      Router-->>Client: 200 envelope，data 是 {"granted": true}
    end
  end
```

### Scenario: 失效的成員身分被拒絕

任務 T 的幾位使用者各自呼叫需要 `task.detail.view` 的任務 T 範圍操作：成員資格已停用的、仍在邀請中的、從未是成員的、在 T 沒有角色的系統管理員，以及只在另一個任務 U 有角色的人。五個人都回 `404`，與任務不存在同一個回應。

```mermaid
sequenceDiagram
  participant Client
  participant Auth as get_current_principal
  participant Perm as require_permission(task.detail.view, taskId)
  participant Authz as Authorizer
  participant Reader as TaskRoleReader
  participant Repo as TaskMembershipRepository
  participant DB

  Client->>Auth: GET /api/v1/authz-probe/tasks/{taskId}/task-task-detail-view（cookie）
  Auth->>Perm: Principal（任何系統角色，系統管理員也一樣）
  Perm->>Authz: authorize(principal, task.detail.view, db, task_id)
  Authz->>Reader: active_roles(db, task_id, user_id)
  Reader->>Repo: active_role_rows({task_id}, user_id)
  Repo->>DB: 同一個 SELECT，只認 membership_status = 'active'
  alt 停用、邀請中、從未是成員、任務不存在，或角色只在別的任務
    DB-->>Repo: 零列
    Reader-->>Authz: 空集合
    Authz-->>Perm: NotFoundError（不讀矩陣，也不跑附加條件）
    Perm-->>Client: 404 NOT_FOUND，message 與不存在的資源相同，data 為 null
  else 有生效角色
    DB-->>Repo: 一到三列
    Reader-->>Authz: 生效角色，往第 3 步（見「任務頁面取聯集」）
  end
  Note over Repo,DB: 已移除的那一列怎麼記依 sa 待決 2（提案 B 時是 removed，同樣零列）。已封存任務的成員算不算生效依待決 4（提案 A 時 active_membership 多一個「任務未封存」條件，同樣零列）
```

### Scenario: 任務層的格關掉後下一次操作被拒

任務 T 的審核員呼叫需要 `task.detail.view` 的操作成功。之後系統管理員在角色設定把審核員 × `task.detail.view` 關掉，他再呼叫一次就回 `403`。

```mermaid
sequenceDiagram
  participant Client
  participant Perm as require_permission(key, taskId)
  participant Authz as Authorizer
  participant Reader as TaskRoleReader
  participant Matrix as AdminPermissionMatrixProvider
  participant Router as 授權探測路由（測試）
  participant DB

  Client->>Perm: 有生效成員身分的人呼叫任務範圍的操作（cookie，第 1、2 步已過）
  Perm->>Authz: authorize(principal, key, db, task_id)
  Authz->>Reader: active_roles(db, task_id, user_id)
  Reader->>DB: 讀生效角色（每次都讀）
  Reader-->>Authz: 生效角色（非空）
  alt 鍵不在白名單、待啟用或不是任務層
    Authz-->>Perm: PermissionDeniedError（不讀矩陣）
    Perm-->>Client: 403 PERMISSION_DENIED
  else 任務層的已啟用鍵
    Authz->>Matrix: lookup(db, task, key, 生效角色)
    Matrix->>DB: 讀版本列與這些角色的格（每次都讀，存檔一 commit 下一次就讀到新值）
    alt 版本列不在、任一生效角色缺列，或全部為關
      Authz-->>Perm: PermissionDeniedError
      Perm-->>Client: 403 PERMISSION_DENIED，只有固定一句，不帶鍵、角色、任務或版本，附加條件沒有執行
    else 每個生效角色的格都在，而且至少一格開
      Authz-->>Perm: AccessGrant
      Perm->>Router: grant
      Router-->>Client: 200 envelope
    end
  end
```

### Scenario: 一頁任務各自回報看不看得了詳情

呼叫端的 service 手上有一頁任務（至多 100 個），要每一列一個「看不看得了詳情」的布林：

- 有生效角色而且那些角色在 `task.detail.view` 至少一格開的列為真。
- 沒有生效角色的列為否：例如沒有任務角色的系統管理員，或只有停用、邀請中的資格。
- 格缺列、版本列不在、全部為關的列為否。
- 整個請求不因某一列為否而被拒絕。

```mermaid
sequenceDiagram
  participant Caller as 呼叫端的 service（第一個是任務列表）
  participant Reader as TaskRoleReader
  participant Repo as TaskMembershipRepository
  participant Authz as Authorizer
  participant Matrix as AdminPermissionMatrixProvider
  participant DB

  Note over Caller: 已通過自己端點的授權（任務列表掛平台層的 task.list.view），手上有這一頁的任務 ID
  Caller->>Reader: active_roles_by_task(db, 這一頁的任務, principal.user_id)
  alt 超過 MAX_TASK_IDS（100）個
    Reader-->>Caller: ValueError（呼叫端的程式錯誤，回 500）
  else 空集合
    Reader-->>Caller: 空的對照（不查詢）
  else 一到 100 個
    Reader->>Repo: active_role_rows(這一頁的任務, user_id)
    Repo->>DB: 一個 SELECT（與「失效的成員身分被拒絕」同一個條件）
    Reader-->>Caller: 每個任務對到生效角色，沒有時是空集合
  end
  Caller->>Authz: task_cells(task.detail.view, db)
  alt 鍵不在白名單、待啟用或不是任務層
    Authz-->>Caller: 一律為否的 TaskCells（不讀矩陣）
  else 任務層的已啟用鍵
    Authz->>Matrix: lookup(db, task, task.detail.view, {project_leader, reviewer, annotator})
    Matrix->>DB: 讀版本列與這個鍵的三格（只讀，不快取）
    Authz-->>Caller: TaskCells（version 與存在的格）
  end
  loop 這一頁的每個任務
    Caller->>Caller: cells.allows(roles[task_id]) 得到布林，不分原因
  end
  Note over Caller: 一頁至多 100 列，多出的讀取固定是成員身分 1 次、矩陣 2 次（版本列與格），不隨列數增加
```

### Scenario: 讀不到成員身分或矩陣時請求失敗而不是回報為否

同一個回報過程中，讀成員身分或讀矩陣的那一次因資料庫錯誤失敗。整個請求以伺服器錯誤失敗，不把任何一列回報成「看不了」。這是 sa 待決 5 的提案，比照平台層的 `allows_system_role`。

```mermaid
sequenceDiagram
  participant Client
  participant Router as 呼叫端的 router
  participant Caller as 呼叫端的 service
  participant Reader as TaskRoleReader
  participant Authz as Authorizer
  participant DB

  Client->>Router: 讀一頁的請求（授權已通過）
  Router->>Caller: 呼叫
  Caller->>Reader: active_roles_by_task(...)
  Reader->>DB: SELECT
  alt 讀成員身分時資料庫錯誤
    DB-->>Reader: 例外
    Reader-->>Caller: 例外原樣往上傳
  else 讀到了
    Caller->>Authz: task_cells(key, db)
    Authz->>DB: 讀版本列與格
    DB-->>Authz: 例外
    Authz-->>Caller: 例外原樣往上傳，不換成「一律為否」
  end
  Caller-->>Router: 例外（get_db 先 rollback 再往外拋）
  Router-->>Client: 5xx 錯誤外層（core 的錯誤外層與 UnhandledExceptionMiddleware），data 為 null，沒有回覆帶「看不了」的 200
```

### Scenario: 三張表在兩種資料庫都能升級也能還原

`alembic upgrade head`、`downgrade base`、再 `upgrade head` 在 SQLite 與 PostgreSQL 都成功，其他表與資料不受影響。三張表有資料時 downgrade 也不出錯。

```mermaid
sequenceDiagram
  participant A as alembic
  participant M as task 組的 migration
  participant DB

  A->>M: upgrade
  alt PostgreSQL
    M->>DB: CREATE TABLE task（九欄、PK、兩個指向 users 的 FK、三個 CHECK、ix_task_updated_at_id），先不加複合 FK
    M->>DB: CREATE TABLE task_config_version（FK 指向 task、兩個 UNIQUE、CHECK）
    M->>DB: CREATE TABLE task_membership（兩個 FK、UNIQUE、兩個 CHECK、ix_task_membership_user_status）
    M->>DB: ALTER TABLE task ADD CONSTRAINT fk_task_id_task_config_version … DEFERRABLE INITIALLY DEFERRED
  else SQLite
    M->>DB: CREATE TABLE task（同上，複合 FK 直接寫在建表裡，SQLite 允許指向還沒建立的表）
    M->>DB: CREATE TABLE task_config_version
    M->>DB: CREATE TABLE task_membership
  end
  A->>M: downgrade
  opt PostgreSQL
    M->>DB: ALTER TABLE task DROP CONSTRAINT fk_task_id_task_config_version
  end
  M->>DB: DROP TABLE task_membership、task_config_version、task（連同索引）
  Note over M,DB: 兩條路都不用 batch 重建表。SQLite 重建一張已被 RESTRICT 指向、又有列的表時，刪舊表那一步會失敗
```

### Scenario: 任務與第一份設定要在同一個交易寫完

寫入任務時，任務與它的第一份設定版本在同一個交易裡寫完才能提交。只寫了任務、沒寫版本，或版本屬於另一個任務，提交就失敗，整筆 rollback。本次的寫入方是測試工廠，之後是 03-02 的建立任務。

```mermaid
sequenceDiagram
  participant W as 寫入方（本次是 tests/factories/tasks.py）
  participant DB

  W->>W: 預先配置 task.id 與 task_config_version.id
  W->>DB: INSERT task（current_config_version_id 指向還沒寫的版本，延後的複合 FK 先不檢查）
  W->>DB: INSERT task_config_version（task_id 指向剛寫的任務，這個 FK 立即檢查並通過）
  W->>DB: INSERT task_membership（例如建立者的 project_leader、active）
  W->>DB: COMMIT
  alt 版本沒寫，或 (task.id, current_config_version_id) 對不到同一個任務的版本
    DB-->>W: 提交失敗（延後的複合 FK），整筆 rollback，三張表都沒有新列
  else 兩邊都在，而且屬於同一個任務
    DB-->>W: 提交成功
  end
```

ORM 寫入時，`Task` 那個 FK 設了 `use_alter=True`，flush 的順序因此是先 `task`、再 `task_config_version`，與上圖相同。

## 成員資格的狀態

本次只讀成員資格，不實作任何轉換；轉換屬 #766（03-03 成員管理），建立者那一筆屬 03-02。下圖只說明讀取端怎麼看每種狀態：只有 `active` 算生效。

```mermaid
stateDiagram-v2
  [*] --> invited : 以 Email 邀請（03-03）
  [*] --> active : 建立任務時的專案負責人（03-02）
  invited --> active : 受邀者登入後（交接點未決）
  active --> disabled : 停用（03-03）
  disabled --> active : 啟用（03-03）
  invited --> removed : 移除（記法依 sa 待決 2）
  active --> removed : 移除
  disabled --> removed : 移除
  note right of active : 只有 active 算生效
```

- `removed` 目前不在 `membership_status` 的允許值裡。sa 待決 2 若採提案 B，允許值多一個 `removed`；採 A 時是刪列，採 C 時另有標記。
- 用「搜尋平台成員」加入時的起始狀態，是 sa 待決 9。
- 不論哪一種轉換或起始狀態，讀取端都只看 `active`、每次重讀，本設計不必跟著改。

## 常駐文件異動

- 常駐文件：
  - `docs/diagrams/architecture/backend-modules.mdx`
  - `docs/diagrams/architecture/endpoint-authorization.mdx`
- 字典與 ER 見下一節。
- `error-codes.mdx` 不改：`NOT_FOUND` 已寫明授權第 2 步的「不是成員、已停用、仍在邀請中」，`PERMISSION_DENIED` 不變。sa 待決 2 或 4 定案、多出「已移除」「已封存」時，再補 `NOT_FOUND` 的觸發條件。

| 文件                         | 節                       | 異動     | 摘要                                                                                                                |
| :--------------------------- | :----------------------- | :------- | :------------------------------------------------------------------------------------------------------------------ |
| `backend-modules.mdx`        | §模組一覽                | 修改     | 開頭的模組清單與表格加 `task`：沒有端點，提供任務成員身分給授權依賴                                                 |
| `backend-modules.mdx`        | §預定模組與資料表歸屬    | 修改     | 開頭改成「看現況欄」；`task` 列改成部分有程式（三張表與任務成員身分讀取，沒有端點）                                 |
| `backend-modules.mdx`        | §task                    | 新增     | 分層表、Class 圖，以及兩張主要 Sequence 圖：授權第 2 步讀生效角色、一次判一頁任務的任務層格                         |
| `backend-modules.mdx`        | §目錄                    | 修改     | `alembic/versions/` 加 task 組三張表；`tests/factories/` 加 `tasks.py`                                              |
| `backend-modules.mdx`        | §`core/` 各模組          | 修改     | `authz.py` 一列加 `task_cells`、`TaskCells`，並寫出兩個 Protocol 的實作者                                           |
| `backend-modules.mdx`        | §app factory 與 lifespan | 修改     | 步驟 1b 把 `TaskRoleReader` 放進 `app.state.task_membership_reader`                                                 |
| `backend-modules.mdx`        | §資料庫雙層              | 修改     | 加「延後的 FK」一列：依資料庫分兩條路的建法與 downgrade、NO ACTION、model 的 `use_alter`，以及不用 batch 重建的理由 |
| `backend-modules.mdx`        | §新增業務模組的檢查清單  | 修改     | 成員身分一項改成「只宣告 `task_id_param`」，並寫出一次判多個任務的做法                                              |
| `backend-modules.mdx`        | §測試輔助                | 修改     | 加 `factories/tasks.py`；改寫 `support/authz.py` 的用途（單元測試用替身，整合測試用真實資料）                       |
| `backend-modules.mdx`        | §已知限制                | 修改     | 授權那一列只剩第 4 步的業務條件與正式的任務範圍端點；平台層端點的列舉補上 `admin`、`dashboard`                      |
| `backend-modules.mdx`        | §決策紀錄                | 新增一列 | 2026-12-10，規劃，待實作後依程式校正                                                                                |
| `endpoint-authorization.mdx` | §不在本表的路徑          | 修改     | 授權探測路由的任務範圍判斷，改讀資料庫裡的成員資格                                                                  |
| `endpoint-authorization.mdx` | §已知限制                | 修改     | 「沒有實作者，一律 `500`」改成只剩任務範圍的正式端點與第 4 步業務條件的資料來源                                     |
| `endpoint-authorization.mdx` | §決策紀錄                | 新增一列 | 2026-12-10，規劃；§端點 不變                                                                                        |

## 資料模型異動

- 字典：`docs/diagrams/architecture/data-table-dictionary.mdx`
- ER：`docs/diagrams/architecture/database-schema.er.json`
- 檢查：字典先改、ER 再同步，之後跑 `node scripts/check-er-data.mjs`（即 `pnpm check:er`）並通過。表、欄與單欄 FK 的數目不變（46、392、43）。
- 已落地標記不在規劃時加：`dba` 依實作的 revision 在三張表標題下加 `**已落地**`，`task` 那一行同時註明只落地第一批九欄；已落地張數 14 → 17。

字典與 ER 這次改的地方。#730 分支先前規劃的五處由本單帶進 `main`，其餘是本單的設計：

| 表                    | 異動                     | 欄位／索引                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | 波及的表（依字典 FK 與被參照）                                                                                                                                                                       | Alembic migration 可逆                                            | SQLite 與 PostgreSQL 的差異                                                                                                                                                          |
| :-------------------- | :----------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `task`                | 新建（分批，第一批九欄） | 九欄：`id`、`created_by_user_id`、`current_config_version_id`、`name`、`status`、`archived_at`、`archived_by_user_id`、`created_at`、`updated_at`。PK `pk_task`；FK `fk_task_created_by_user_id_users`、`fk_task_archived_by_user_id_users`（RESTRICT）；延後複合 FK `fk_task_id_task_config_version`（NO ACTION，`DEFERRABLE INITIALLY DEFERRED`）；CHECK 建議名 `ck_task_status_allowed`（五個值，字典已寫明）、`ck_task_name_length`（`length(name) <= 100`）、`ck_task_archived_pair`；索引 `ix_task_updated_at_id (updated_at, id)` | 指向 `users`（`users` 不改）。被 `task_config_version`、`task_membership` 參照；之後被 `task_guideline_version`、`task_reviewer_roster_member`、`run` 組各表參照；`audit_events.task_id` 目前沒有 FK | 可逆：`downgrade` 刪表，表內資料不保留，這是建表 migration 的常態 | 複合 FK 的建法與 downgrade 分兩條路（見「三張表在兩種資料庫都能升級也能還原」）。`varchar(100)` 在 SQLite 不檢查長度，所以另加長度 CHECK。時間欄用 `UtcDateTime`，SQLite 存 UTC 文字 |
| `task_config_version` | 新建（整張）             | 六欄。PK；FK `fk_task_config_version_task_id_task`（RESTRICT）；UNIQUE `uq_task_config_version_task_id_version_no` 與 `uq_task_config_version_task_id_id`（後者是複合 FK 的父鍵，字典新寫明）；CHECK `version_no >= 1`。`config_payload` 的型別依 ADR-003 D7 改成 `jsonb`；`outputs[]` 的每一項定為輸出類型清單的 key                                                                                                                                                                                                                    | 指向 `task`，也被 `task` 的複合 FK 參照（循環）                                                                                                                                                      | 可逆                                                              | `config_payload` 在 PostgreSQL 是 `jsonb`、SQLite 是 JSON 文字。兩個 UNIQUE 的第一欄都是 `task_id`，命名慣例只取第一欄會撞名，所以明寫名稱。`char(64)` 在 SQLite 不檢查長度          |
| `task_membership`     | 新建（整張）             | 八欄。PK；FK `fk_task_membership_task_id_task`、`fk_task_membership_user_id_users`（RESTRICT）；UNIQUE `uq_task_membership_task_id_user_id_task_role`；CHECK：`task_role` 限三種（值等於 `core.permissions.TASK_ROLES`）、`membership_status` 限 `invited`／`active`／`disabled`；索引 `ix_task_membership_user_status (user_id, membership_status)`                                                                                                                                                                                     | 指向 `task`、`users`。之後被 `task_reviewer_roster_member`（複合 FK）以及 run、annotation、review、work 各組以成員資格記操作者的表參照                                                               | 可逆                                                              | 本身沒有差異。sa 待決 2 採提案 B 時，UNIQUE 換成部分唯一索引，兩種資料庫都支援，本專案已有前例                                                                                       |

隨 sa 待決而變的資料模型（clarification 定案後由 `sd` 回修字典、ER 與本節，`dba` 照最後的版本寫 migration）：

| sa 待決 | 讀法                             | 資料模型的差異                                                                                                                                                                             |
| :------ | :------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2       | 提案 B：保留並標成「已移除」     | `membership_status` 的 CHECK 加 `removed`；`uq_task_membership_task_id_user_id_task_role` 換成部分唯一索引 `… WHERE membership_status <> 'removed'`；字典與 ER 的那一欄、待決第 4 列跟著改 |
| 2       | 讀法 A：刪列；讀法 C：沿用同一列 | 讀法 A 照字典現況。讀法 C 也需要一個「已移除」的標記，可以是 CHECK 加一個值，或另加一個時間欄                                                                                              |
| 3       | 讀法 B：還沒有帳號的邀請         | 本單就要讓 `user_id` 可空、加 `invited_email` 與 CHECK（沒有帳號時只能是邀請中），並改唯一限制；或另建一張邀請表，`task_membership` 不動。讀法 A 照字典現況                                |
| 4       | 提案 A：已封存當成沒有成員身分   | 沒有欄位異動；`active_membership` 多一個「任務未封存」的條件（`EXISTS` 子查詢對 `task.archived_at IS NULL`）                                                                               |

種子的分工：

- `tests/factories/tasks.py` 由本單新增，單元與整合測試用。
- e2e 的 `e2e/shared/task_db.py` 屬 #730。
- migration 不寫任何正式資料。

## 給使用者的介面說明

本次改到 `app/core/authz.py`。`TaskRoleReader` 是 `core` 定義的 Protocol 的實作，一併說明。

**`Authorizer.task_cells(key, db) -> TaskCells` 與 `TaskCells.allows(roles, *, acting_role=None) -> bool`**

| 項目                     | 說明                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| :----------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 例外：拒絕還是故障       | 不丟任何「拒絕」。下列情形都回一律為否的 `TaskCells`，或讓 `allows` 回 `False`：鍵不在白名單、待啟用、不是任務層；版本列不在；生效角色缺列；全部為關；沒有生效角色；作用角色不在生效角色裡。`PermissionMatrixProvider.lookup`（`admin` 的實作）丟的例外，例如資料庫故障，原樣往上傳，屬伺服器故障，呼叫端不得接住後改成「為否」。`allows` 是純函式、不丟例外；`roles` 裡若有不是任務角色的值，那個值沒有格，結果為否                                                                                                             |
| 同步或 async             | `task_cells` 是 async，一次呼叫讀兩次資料庫（版本列，以及這個鍵的三格）。`allows` 是同步純函式、不做 I/O，可以放在迴圈裡逐列呼叫                                                                                                                                                                                                                                                                                                                                                                                                 |
| 失敗後誰重試或清理       | 不寫任何東西，沒有要清理的，也不重試。讀取失敗時請求失敗，`get_db` 在例外時 rollback；要不要再試由使用者在畫面上決定                                                                                                                                                                                                                                                                                                                                                                                                             |
| 生命週期與可跨越的邊界   | `TaskCells` 是 frozen dataclass，只代表「這個請求讀到的矩陣」：不跨請求保存，不放進 `app.state` 或模組層全域，也不序列化進任何回應（`cells` 與 `version` 都不得出現在 payload）。它讀的是請求的 `AsyncSession`，不給 worker 的同步 session 用。`roles` 必須是這個請求讀到的生效角色（`TaskRoleReader` 的結果或 `AccessGrant.task_roles`），不得取自請求參數                                                                                                                                                                      |
| 下一個已知呼叫者怎麼呼叫 | #730 的 `TaskListService.list_tasks` 讀完一頁之後，先以 `TaskRoleReader().active_roles_by_task(db, 這一頁的任務 ID, principal.user_id)` 一次讀生效角色（同模組，直接呼叫），再以 `await authorizer.task_cells(PermissionKey.TASK_DETAIL_VIEW, db)` 讀一次格，逐列 `cells.allows(roles[task_id])` 得到 `canViewDetail`；同一份角色也拿來算 `canDelete`。之後 #763 的任務詳情先掛 `require_permission(TASK_DETAIL_VIEW, task_id_param="taskId")`，各分頁與按鈕「可不可用」再對各個鍵呼叫 `task_cells`，角色取自 `grant.task_roles` |

**`TaskRoleReader.active_roles(db, task_id, user_id)` 與 `active_roles_by_task(db, task_ids, user_id)`**

| 項目                     | 說明                                                                                                                                                                                                                                                   |
| :----------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 例外：拒絕還是故障       | `active_roles_by_task` 收到超過 `MAX_TASK_IDS`（100）個任務時丟 `ValueError`。這是呼叫端的程式錯誤，屬伺服器故障（`500`），不是使用者能修正的拒絕。資料庫故障原樣往上傳。查不到角色不是例外，回空集合：`authorize` 把它轉成 `404`，`allows` 把它當成否 |
| 同步或 async             | 兩個方法都是 async，一次呼叫一個 `SELECT`；空集合不查詢                                                                                                                                                                                                |
| 失敗後誰重試或清理       | 只讀，不 commit，沒有要清理的                                                                                                                                                                                                                          |
| 生命週期與可跨越的邊界   | 物件沒有狀態：`create_app` 建一個實例放進 `app.state.task_membership_reader`，所有請求共用。每次呼叫用傳入的 session，不保存 session 或結果，也不快取（S3）。只用在 API 的 async session；worker 需要時另開同步的讀法                                  |
| 下一個已知呼叫者怎麼呼叫 | `Authorizer.authorize` 的第 2b 步：每個宣告 `task_id_param` 的端點都經它，第一個正式端點是 #763 的任務詳情。#730 在同模組直接呼叫 `active_roles_by_task`。其他模組經 `task` service 的公開函式呼叫（D12），各加一條 `ignore_imports`                   |

## 權限檢查點

授權依 [security-agent-rules S3](../../../docs/development/rules/security-agent-rules.mdx#s3-授權的四段順序) 的四段順序。兩種用法用同一套規則：

| 步驟                      | 任務範圍的操作（`require_permission(key, task_id_param=…)`）                                                                                    | 一頁任務的回報（`active_roles_by_task` 加 `task_cells`）                                                                |
| :------------------------ | :---------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------- |
| 1 登入者與帳號狀態        | `get_current_principal`：cookie、帳號啟用、`credential_version`，沿用                                                                           | 呼叫端自己的端點已經做完                                                                                                |
| 2 系統角色與任務成員身分  | 系統角色取自資料庫，不參與任務層。`TaskRoleReader.active_roles` 只認 `active`：空集合，或作用角色不在其中，回 `404 NOT_FOUND`，與任務不存在相同 | `active_roles_by_task` 走同一個查詢；空集合的那一列為否                                                                 |
| 3 permission key 與矩陣格 | 鍵在白名單且已啟用、層級是任務層、版本列在、每個生效角色的格都在、至少一格開；任一不成立回 `403 PERMISSION_DENIED`                              | 同一個判格函式；任一不成立為否，不拒絕                                                                                  |
| 4 附加條件                | 端點宣告的條件依序執行；讀標準答案由 `GroundTruthBarrier` 對所有人回 `404`                                                                      | 回報不含第 4 步。各功能的資源條件（狀態、指派、審核者身分、資料集可見性）由功能自己檢查；回報為真，不代表能碰那一筆資料 |

- **不超出 PRD §權限矩陣**：不新增權限鍵，不改任何格的值，也不放寬任何角色。系統角色不隱含任務角色，沒有任務角色的系統管理員在第 2 步就不通過。上限之外、預設關卻能被打開的 15 格怎麼處理，是 sa 待決 1，本設計照存的值判斷，沒有自行加上限檢查。
- **每次重讀**：系統角色、成員身分與矩陣每次請求都讀，不快取（S3、ADR-004 D6）。
- **欄位遮蔽**：本次沒有任何回應，所以沒有要遮蔽的欄位。生效角色、`TaskCells`、矩陣版本都只在後端程式裡用，不進回應。#730 只把布林 `canViewDetail` 放進回應，不帶原因、角色或鍵（03-01 §點任務進入任務詳情 第 3 條）。
- **測試集答案不外露**（Hard Rule 6、S5、S6）：三張表都不存標準答案或測試集辨識資訊。
  - `task`：名稱、狀態、封存。
  - `task_config_version.config_payload`：任務設定，例如大分類、輸入類型、輸出類型、欄位用途。其中「用途是輸出的欄位」是建立者公開給標記員的預標記，不是答案（03-02 §從資料集帶入預設值 的警示）。
  - `task_membership`：角色與狀態。
  - 標準答案在 `dataset_item_private`，只有計分程序讀得到；本次不碰那張表。
  - 03-02 之後擴充 `config_payload` 時也不得放入答案，由那張單的審查把關。
- **任務設定驅動**（Hard Rule 5）：沒有任何依任務類型的分支。`config_payload` 是 JSON；五個任務狀態是 PRD 的共用狀態機，不是任務類型。

## 技術待決問題與風險

| #   | 問題                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | 處理方式                                                                                                                                                                                                                                                        |
| :-- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| T1  | **`config_payload` 是 `json` 還是 `jsonb`**：字典原本寫 `json`，#730 system-design 的 T2 也照 `json` 分析；[ADR-003 D7](../../../docs/development/adr/003-backend-architecture.mdx#d7-資料庫分兩層) 與 architecture §資料庫雙層 寫「任務設定存成 JSONB（Lite 層為 SQLite JSON）」。AGENTS.md 的順序是 ADR 先於常駐文件，所以照 ADR，字典與 ER 已改成 `jsonb`。#730 的「取出 `outputs` 子樹、轉文字、比對 `"key"`」在 `jsonb` 下仍成立：`jsonb` 轉文字會正規化空白，但比對字串只含引號與 key                                                                                                                                                                                                                                                                                                                                                                                  | 照 ADR-003 D7；列出來給 clarification 確認                                                                                                                                                                                                                      |
| T2  | **延後複合 FK 的落地**：migration 依資料庫分兩條路（見「三張表在兩種資料庫都能升級也能還原」），model 設 `use_alter=True`。兩個風險：（a）`compare_metadata` 的 drift 測試在 SQLite 反射時，未必讀得出 `DEFERRABLE`，可能誤報或漏報；（b）SQLite 有資料時的 downgrade，依賴三個 `DROP` 在同一個交易裡、延後的 FK 在提交時才檢查                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | `dba` 在兩種資料庫跑 drift 測試，並加「有資料時 downgrade 不出錯」的整合測試；SQLite 反射讀不出時，在測試寫明比對方式，不靠略過                                                                                                                                 |
| T3  | **`task` 後補欄位**：第一批不含 `dataset_version_id`、`current_guideline_version_id` 等八欄。SQLite 的 `ADD COLUMN` 加不了沒有預設值的 `NOT NULL` 欄位，也加不了帶 FK 的 `NOT NULL` 欄位，只能重建 `task`；而 `task_config_version`、`task_membership` 有列指向它時，重建會撞上 RESTRICT                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | 字典已寫明「後補的 `NOT NULL` 欄位要在第一筆任務寫入之前補齊」；交給建立任務（03-02）的 change。正式環境在那之前沒有任何寫入任務的路徑                                                                                                                          |
| T4  | **交易與 session**：本次全部只讀。`TaskRoleReader` 與 `task_cells` 用請求的 `AsyncSession`，不 commit；例外時由 `get_db` rollback。API 的 async session 與 worker 的同步 session 分離，本次沒有 worker 或 Celery 的讀法。`TaskRoleReader` 沒有狀態，多個請求同時用同一個實例是安全的                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | 照 [B3](../../../docs/development/rules/backend-agent-rules.mdx#b3-session-的生命週期)、[B4](../../../docs/development/rules/backend-agent-rules.mdx#b4-交易的擁有層)                                                                                           |
| T5  | **效能**：每個任務範圍的請求，第 2b 步一個 `SELECT`，走 `uq_task_membership_task_id_user_id_task_role` 的前兩欄或 `ix_task_membership_user_status`；`task_cells` 兩個 `SELECT`；列表一頁 100 列只多三次讀取。不快取，依 S3 與 ADR-004 D6 的第一版。PostgreSQL 的 FK 欄不會自動建索引，`task.created_by_user_id`、`archived_by_user_id` 沒有索引；但帳號刪除是就地匿名化、不刪 `users` 列，RESTRICT 的檢查不會發生                                                                                                                                                                                                                                                                                                                                                                                                                                                            | 不預先優化；出現實際瓶頸再另開 issue                                                                                                                                                                                                                            |
| T6  | **批次的 `IN` 清單大小**：`MAX_TASK_IDS` 是 100，等於列表一頁的上限（03-01 §排序與分頁 第 2 條），遠低於 SQLite 的變數上限                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | 照 `actor_names` 的前例                                                                                                                                                                                                                                         |
| T7  | **沒有端點的模組**：`router.py`、`schemas.py` 只有模組說明，用來滿足分層契約（前例是 `dashboard` 的 `repository.py`）。`create_app` 不掛 router，`OPENAPI_TAGS` 不加 `task`，`backend/openapi.json` 不變。`test_layer_boundaries.py` 以萬用字元涵蓋新模組，不必改                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | 模組掛載與 tag 由 #730 加（#730 system-design T8）                                                                                                                                                                                                              |
| T8  | **測試與 S10**：有了真實來源，任務範圍授權的整合測試不再用替身取代成員身分。<br>• `tests/integration/test_authz_task.py` 改用 `tests/factories/tasks.py` 寫進資料庫的成員資格，兩種資料庫都跑，涵蓋生效、停用、邀請中、從未是成員、沒有任務角色的系統管理員、換成另一個任務、聯集、作用角色、格被關掉、認不得與待啟用的鍵、缺列、版本列不在；「已移除」「已封存」依待決 2、4。<br>• `TaskCells` 的判格規則在 `tests/unit/` 以 `FakePermissionMatrixProvider` 測（純規則）。<br>• `TaskRoleReader` 在 `tests/integration/task/` 兩種資料庫都測：批次、上限、空集合，以及「一頁 100 個只有一次查詢」。<br>• `test_main.py` 改成斷言 `app.state.task_membership_reader` 是 `TaskRoleReader`。<br>• `test_check_constraints_match_migrations.py` 加三個由程式推出的 CHECK（`task_role`、`status`、`membership_status`）。<br>• `test_db_comments.py` 的 `LANDED_TABLES` 加三張表 | planner 依此排 tasks；測試位置依 [testing-agent-rules T1](../../../docs/development/rules/testing-agent-rules.mdx#t1-三層的範圍位置指令與生命週期)                                                                                                              |
| T9  | **與 #730 分支的合併衝突**：#730 的 `feat/task-list` 改過同一批常駐文件段落，包括字典 §五 三張表與 2026-12-09 的決策紀錄、ER 的 note、`backend-modules.mdx` 的 §task 與 §預定模組與資料表歸屬                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | #730 依它的 D27 接續時，先以本單合併後的 `main` 為準：三張表的部分不再改，只留「標記階段由 `status` 推出」；§task 把列表與刪除的內容併進本單建立的那一節；介面名稱改用本文的 `TaskRoleReader.active_roles_by_task`、`Authorizer.task_cells`、`TaskCells.allows` |
| T10 | **路線圖同步**（issue 驗收條件第 6 條）不是 `sd` 的產出                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | planner 在 tasks 排一個 `[@technical-writer]` 工作，同步 `docs/product/roadmap.mdx` 的 §排序依據 與決策紀錄                                                                                                                                                     |

## system-analysis 待決問題的技術提案

只寫技術提案與影響，不定案，由 clarification 在那個停點處理。牽涉規格或 PRD 上限的只列選項。

| sa 待決              | 技術提案                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | 對本設計的影響                                                                                                                                                                                                                          |
| :------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 上限外的格         | 只列選項，牽涉 PRD 上限：<br>• **A**：判定照存的值，也就是本設計的現況，不加上限資料。<br>• **B**：判定另外套用 PRD 上限：`permissions.py` 的 `PermissionSpec` 為每個任務層鍵加上限，判格函式先與上限取交集。<br>• **C**：用 spec-writing 把上限外的任務層格改成固定關：`_task` 加 `fixed`，角色設定的儲存本來就擋固定格，`AdminPermissionMatrixProvider` 也已會對被改壞的固定格記 WARNING；初始值本來就是關，但要補一個資料庫 CHECK 或資料修正。<br>專案負責人 ×「以審核員身分審核」算不算上限內，三種讀法都要一併決定 | **A**：沒有異動。<br>**B**：`authz.py` 與 `permissions.py` 各多一處；既有 Scenario「標準答案不經任何角色放行」打開標記員 × `task.detail.view` 的前提要改；`test_authz_task.py` 跟著改。<br>**C**：本單不動，另開單或折進 06-02 既有的單 |
| 2 移除               | 提案 **B**：保留那一列並標成 `removed`（只在資料層，不顯示），唯一限制改成只限未移除的部分唯一索引。理由：<br>• 讀法 A 在成員有任何標記、審核或工時紀錄之後就刪不掉，那些表以 RESTRICT 指向成員資格。<br>• 讀法 C 同樣需要一個「已移除」標記，而且新舊兩段任期會混在同一列。<br>讀取端不受影響，只認 `active`                                                                                                                                                                                                           | **B**：本單 migration 的 CHECK 多一個值、UNIQUE 換成部分唯一索引，字典與 ER 同步；「已移除」的測試可以直接寫入資料。<br>**A、C**：照字典現況；「已移除」的測試在 A 等於「不是成員」，C 要另加欄位。<br>判定結果在三種讀法下都相同       |
| 3 尚無帳號的邀請     | 提案 **A**：本單照字典，`user_id` 必填。理由：本單沒有寫入路徑，讀取端只看 `user_id` 與 `active`，任何一種記法都不改讀取查詢。<br>提醒 #766：若選「同一張表、`user_id` 可空」，SQLite 要重建 `task_membership`；那時若已有別的表以 RESTRICT 指向它並且有列，重建會失敗。另一種做法是另建一張邀請表，`task_membership` 不動                                                                                                                                                                                              | **A**：沒有異動。<br>**B**：本單就要讓 `user_id` 可空、加 `invited_email` 與 CHECK，並改唯一限制，字典與 ER 同步。<br>**C**：走 spec-writing，本單不動                                                                                  |
| 4 封存               | 提案 **A**：`active_membership` 加「任務未封存」的條件，授權第 2 步、一頁回報與 #730 的可見範圍一起適用，每個任務範圍的功能預設「已封存就找不到」。理由：<br>• 規格的結果對每個角色、每個入口都一樣，放在共用判定，功能就不會漏加條件。<br>代價是之後若有「復原封存」的功能，它要走平台層的授權，不能用任務範圍的授權                                                                                                                                                                                                   | **A**：查詢多一個 `EXISTS` 子查詢；`test_authz_task.py` 加「已封存」的案例；`error-codes.mdx` 的 `NOT_FOUND` 補一句含已封存。<br>**B**：本單不動，各功能自己宣告 `task_state` 條件                                                      |
| 5 回報讀取失敗       | 提案：比照平台層的 `allows_system_role`。回報只有是或否，不拒絕、不分原因；讀成員身分或矩陣失敗則原樣往上傳，整個請求以 5xx 失敗。理由：把讀取失敗回報成「看不了」，整頁每一列都會顯示看不了，等於把故障偽裝成資料                                                                                                                                                                                                                                                                                                      | 本設計已照提案，`task_cells` 不接住例外，見「讀不到成員身分或矩陣時請求失敗而不是回報為否」。若改成「失敗算否」，`TaskCells` 要接住例外並記 log，與平台層不一致                                                                         |
| 6 核心與實作的位置   | 提案照既有決定（ADR-004 D6、architecture §授權四步 末段）：<br>• 判定與讀取介面在 `app/core/authz.py`：`TaskMembershipReader`、`Authorizer.task_cells`、`TaskCells`。<br>• 讀取的實作是 `task` 模組的 `TaskRoleReader`，在 `app/main.py` 組裝。<br>建議把 issue 驗收條件第 2 條改寫成「任務層權限格的判定在 `backend/app/core/`，成員身分的讀取由 `task` 模組實作 core 定義的介面，在 `app/main.py` 接上」                                                                                                              | 本設計已照提案。tasks 的群組依此分：`dba` 寫三張表與 migration；`backend-developer` 寫 `task` 模組、`core` 與組裝                                                                                                                       |
| 7 03-03 的兩種角色   | 沒有技術提案：`task_role` 的 CHECK 收三種，值等於 `core.permissions.TASK_ROLES`，與 PRD 一致                                                                                                                                                                                                                                                                                                                                                                                                                            | 無                                                                                                                                                                                                                                      |
| 8 業務流程           | 沒有技術提案                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | 無；只影響 specs 的追溯寫法                                                                                                                                                                                                             |
| 9 成員生命週期的缺口 | 沒有技術提案：讀取每次從資料庫讀、只認 `active`，任何起始狀態與轉換都不必改本設計；加入後是 `active` 的人，下一個請求就看得了詳情                                                                                                                                                                                                                                                                                                                                                                                       | 無；影響 #766                                                                                                                                                                                                                           |
| 10 兩種結果或三種    | 提案：共用判定維持兩種結果。沒有生效成員身分回 `404`，與不存在相同；有身分但格關回 `403`。不多回第三種原因，否則會讓呼叫端分得出「有沒有成員身分」「任務存不存在」（S3「被隱藏的任務不洩漏它存在」）。03-03 的三種畫面由 #763 依情境對應：進入時被擋，或已在頁面上重查時被擋                                                                                                                                                                                                                                            | 維持兩種：本設計不變。要分第三種：`authorize` 多一種錯誤，牽動 `permission-authorization` 既有 Scenario「失效的成員身分被拒絕」                                                                                                         |
