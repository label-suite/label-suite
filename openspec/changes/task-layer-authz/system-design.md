# System Design

本次是共用基礎建設（#1019），沒有新端點，也沒有畫面。後端多了三件事：

- **任務成員身分有了真實來源**：
  - 新增業務模組 `task`，落地 `task`（第一批九欄）、`task_config_version`、`task_membership` 三張表。
  - 以 `TaskRoleReader` 實作 `app/core/authz.py` 既有的 `TaskMembershipReader`，由 `create_app` 放進 `app.state.task_membership_reader`。
  - 授權第 2 步原本沒有來源，任務範圍的操作一律以 `RuntimeError`（`500`）失敗；接上之後改讀資料庫。
  - 有效成員只認 `active`，而且任務沒有封存（D3）。成員被移除時保留那一列、標 `removed`，唯一限制只算未移除的列（D1）。
- **任務層權限格可以「不拒絕、只回報」**：
  - `app/core/authz.py` 加 `Authorizer.task_cells(key, db)` 與 `TaskCells.allows(roles, acting_role=None)`。
  - 呼叫端用已讀出的生效角色判格，一頁多個任務只讀一次矩陣，對應 #730 system-design 的 T9 與 #730 D27。
  - 讀成員身分或矩陣失敗時整個請求失敗，不回報為否（D4）。
- **判定套用 PRD 上限**（Q1）：
  - `app/core/permissions.py` 的 `PermissionSpec` 加 `ceiling`，逐鍵寫出每個適用格在不在 PRD §權限矩陣 的上限內。
  - 第 3 步、`allows_system_role` 與 `TaskCells.allows` 共用同一個判格函式 `_cells_pass`，取「矩陣存的值」與「PRD 上限」的交集：上限外的格不論存的值都當關。
  - 06-02 的規格 PR 把上限外的任務層格改成固定關（06-02 Q40），角色設定在 #1022 跟進。兩者落地之後，這個交集仍保留，作為縱深防禦。
  - 專案負責人 ×「以審核員身分審核」屬上限內（Q2；06-02 Q41）。審核員 ×「處置最終例外」「裁定爭議」屬上限外（06-02 Q40）。

範圍與邊界以 `system-analysis.md` 為準。三件已定案的事照定案：

- 模組內分層：程式放 `app/modules/task/`。
- 成功回應包一層 envelope、路徑前綴 `/api/v1`：本次沒有端點，這兩項沒有落點。

程式位置照 D5：判定與讀取介面在 `app/core/`，讀取的實作在 `task` 模組，於 `app/main.py` 接上。依據是 ADR-004 D6 與 architecture §授權四步 末段。

本份已依 clarification（8e29e4c5）回修：Q1、Q2 由維護者回覆，D1–D12 由主 session 依維護者授權裁定。原本寫成提案、或隨 sa 待決而變的地方都改成定案，並標出出處，逐題見最後一節。正文裡沒有前綴的 Q、D 編號都指本 change 的 clarification；別處的決議寫成「#730 D27」「06-02 Q40」這樣。

## 元件清單

| 層             | 元件（檔案）                                                                                                                                                                                                                                                                                                                      | 職責                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | 新增／沿用                    |
| :------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------- |
| 入口（測試）   | 授權探測路由（`backend/tests/authz_probe.py`）                                                                                                                                                                                                                                                                                    | 本次沒有業務端點，任務範圍授權的整合測試經它走 `require_permission`；正式端點由 #730 起的功能單加。讀標準答案的路由多一條 `annotation.annotate`（路徑 `…/tasks/{taskId}/annotate-ground-truth`，輔助函式 `annotate_answer_path`），讓標記員用他在 PRD 上限內的鍵走到第 4 步；原本 `task.detail.view` 那條保留（T8）；另加一條會依序呼叫 `TaskRoleReader().active_roles_by_task` 與 `Authorizer.task_cells` 的探測路由，驗讀取失敗時端點回 `500 INTERNAL_ERROR`、`data` 為 `null`（design 決策 13） | 修改（加一條路由）            |
| Router         | `app/modules/task/router.py`                                                                                                                                                                                                                                                                                                      | 只有模組說明：沒有端點、不掛進 `/api/v1`。分層契約 `Module layers` 要求每個模組都有 router，所以保留這個檔                                                                                                                                                                                                                                                                                                                                                                                         | 新增（空）                    |
| Service        | `TaskRoleReader`、`MAX_TASK_IDS`（`app/modules/task/service/memberships.py`，由 `service/__init__.py` 匯出）                                                                                                                                                                                                                      | `active_roles(db, task_id, user_id)` 實作 `core.authz.TaskMembershipReader`；`active_roles_by_task(db, task_ids, user_id)` 一次讀一批（至多 100 個）。兩個方法走同一個查詢，只讀、不快取、不 commit；物件沒有狀態，一個實例放在 `app.state` 給所有請求共用                                                                                                                                                                                                                                         | 新增                          |
| Repository     | `TaskMembershipRepository`、模組層函式 `active_membership(user_id)`（`app/modules/task/repository.py`）                                                                                                                                                                                                                           | 以一個 `SELECT` 讀生效角色列。有效成員的 SQL 條件只寫在 `active_membership` 一處：`membership_status = 'active'`，加上以 `EXISTS` 子查詢確認任務的 `archived_at` 為空（D3）；#730 篩「自己參與的任務」時也用它；不 commit；資料庫裡不是三種任務角色之一的值不回                                                                                                                                                                                                                                    | 新增                          |
| Model          | `Task`、`TaskConfigVersion`、`TaskMembership`（`app/modules/task/models/` 套件的 `tasks.py`、`config_versions.py`、`memberships.py`）                                                                                                                                                                                             | 三張表的 ORM 對映。`Task` 只有第一批九欄；指向當前設定版本的延後複合 FK 設 `use_alter=True`（只管 DDL 的建立順序，不影響 ORM 的寫入順序，兩個 model 之間沒有 relationship）；`config_payload` 用 `JSON().with_variant(JSONB(), "postgresql")`（D10）；`TaskMembership` 的唯一限制是只算未移除列的部分唯一索引 `ix_task_membership_task_user_role_not_removed`，`postgresql_where` 與 `sqlite_where` 寫同一個條件 `membership_status <> 'removed'`（D1）                                            | 新增                          |
| 常數           | `TaskStatus`、`TASK_STATUSES`（`app/modules/task/statuses.py`）                                                                                                                                                                                                                                                                   | 五個任務狀態的 key，`task.status` 的 CHECK 由它推出；#730 之後在同一檔加名稱與 `stage_of`                                                                                                                                                                                                                                                                                                                                                                                                          | 新增                          |
| 常數           | `MembershipStatus`、`MEMBERSHIP_STATUSES`（`models/memberships.py`）                                                                                                                                                                                                                                                              | 成員狀態的四個允許值 `invited`、`active`、`disabled`、`removed`（D1），`membership_status` 的 CHECK 由它推出；`removed` 不是畫面上的狀態，只有 `active` 算生效                                                                                                                                                                                                                                                                                                                                     | 新增                          |
| Schema         | `app/modules/task/schemas.py`                                                                                                                                                                                                                                                                                                     | 只有模組說明（理由同 router）                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | 新增（空）                    |
| 授權（core）   | `TaskCells`、`Authorizer.task_cells`、模組層私有函式 `_cells_pass`（`app/core/authz.py`）                                                                                                                                                                                                                                         | 任務層格的回報：讀一次某個鍵在三個任務角色的格，連同這個鍵的 `ceiling` 放進 `TaskCells`，再用已讀出的生效角色判斷。`_cells_pass` 是第 3 步、`allows_system_role` 與 `TaskCells.allows` 共用的判格函式，取矩陣存的值與 PRD 上限的交集（Q1）                                                                                                                                                                                                                                                         | 新增（擴充既有檔）            |
| 授權（core）   | `Authorizer.authorize`（第 3 步的 `_require_cell`）、`allows_system_role`                                                                                                                                                                                                                                                         | `_require_cell` 與 `allows_system_role` 改呼叫 `_cells_pass`，第 3 步因此多了上限：任務層上限外的格存成開也回 `403`，回報為否（Q1）。平台層在上限外的格都是固定關，資料庫 CHECK 已擋，所以平台層的結果不變。第 2b 步改由真實來源提供資料，介面不變                                                                                                                                                                                                                                                 | 修改（第 3 步加上限）         |
| 授權（core）   | `check_conditions`、`require_permission`、`get_authorizer`、`PermissionDeniedError`、`GroundTruthBarrier`（`app/core/authz.py`），以及 `AccessGrant`、`AccessContext`、`TaskMembershipReader`、`PermissionMatrixProvider`、`MatrixLookup`、`ConditionKind`、`AccessCondition`（定義在 `authz_types.py`，由 `authz.py` re-export） | 授權第 2b、4 步與依賴工廠，行為不變                                                                                                                                                                                                                                                                                                                                                                                                                                                                | 沿用                          |
| 授權（core）   | `app/core/authz_types.py`                                                                                                                                                                                                                                                                                                         | 純搬移（B11）：`ConditionKind`、`MatrixLookup`、`AccessContext`、`AccessGrant` 與三個 Protocol（`PermissionMatrixProvider`、`TaskMembershipReader`、`AccessCondition`）從 `authz.py` 原樣搬來，不改行為；`authz.py` 從它 import 並照舊列在 `__all__`。只 import `app.core` 與標準庫、SQLAlchemy 型別。新元件 `TaskCells`、`task_cells`、`_cells_pass` 仍放在 `authz.py`（約 70 計數行加上去會超過 400，所以先搬出型別）                                                                            | 新增（B11 拆檔，不改行為）    |
| 權限（core）   | `PermissionSpec`、`_system`、`_task`，以及 `PERMISSION_REGISTRY` 的 24 筆登錄（`app/core/permissions.py`）                                                                                                                                                                                                                        | `PermissionSpec` 加 `ceiling: Mapping[str, bool]`：這個鍵每個適用格在不在 PRD 上限內。`_system`、`_task` 各多一個必填的 `ceiling` 參數，逐鍵明寫，不由 `initial` 或 `fixed` 推出；逐格見 §權限檢查點                                                                                                                                                                                                                                                                                               | 修改                          |
| 權限（core）   | `TaskRole`、`TASK_ROLES`、`PermissionKey`（`app/core/permissions.py`）                                                                                                                                                                                                                                                            | 任務角色的值（也是 `task_role` CHECK 的值）與白名單                                                                                                                                                                                                                                                                                                                                                                                                                                                | 沿用                          |
| 矩陣（admin）  | `AdminPermissionMatrixProvider`                                                                                                                                                                                                                                                                                                   | `task_cells` 以三個任務角色呼叫它的 `lookup`；回的仍是矩陣存的值，上限只在 `core` 套用；不改                                                                                                                                                                                                                                                                                                                                                                                                       | 沿用                          |
| 組裝           | `create_app`（`app/main.py`）                                                                                                                                                                                                                                                                                                     | `app.state.task_membership_reader = TaskRoleReader()`；docstring 拿掉「沒有實作者」的說明                                                                                                                                                                                                                                                                                                                                                                                                          | 修改                          |
| 資料庫（core） | `Base`、`NAMING_CONVENTION`、`UtcDateTime`、`utc_now`、`get_db`                                                                                                                                                                                                                                                                   | model 基底、約束命名、UTC 時間欄、請求的 `AsyncSession`                                                                                                                                                                                                                                                                                                                                                                                                                                            | 沿用                          |
| Migration      | `backend/alembic/versions/<日期>_<revision>_create_task_tables.py`                                                                                                                                                                                                                                                                | 建三張表、延後複合 FK 與部分唯一索引，可還原；接在實作當時的 head，目前是 `504d4e0682a9`                                                                                                                                                                                                                                                                                                                                                                                                           | 新增（`dba`）                 |
| 測試輔助       | `tests/factories/tasks.py`（`add_task`、`add_membership`）                                                                                                                                                                                                                                                                        | 以 ORM 在同一個交易寫任務與第一份設定（可指定封存），另寫成員資格（可指定角色與狀態，含 `removed`）                                                                                                                                                                                                                                                                                                                                                                                                | 新增                          |
| 測試輔助       | `tests/support/authz.py` 的 `FakeTaskMembershipReader`、`FakePermissionMatrixProvider`                                                                                                                                                                                                                                            | `Authorizer` 的單元測試繼續用；任務範圍的整合測試改用真實資料（T8）                                                                                                                                                                                                                                                                                                                                                                                                                                | 沿用（Protocol 不變，不必改） |
| 測試輔助       | `tests/support/task_authz.py`                                                                                                                                                                                                                                                                                                     | 從 `tests/integration/test_authz_task.py` 搬出登入與斷言的 helper（沒有 `test_` 前綴，pytest 不收集），給 `test_authz_task*.py` 三個檔共用；成員資格一律以 `tests/factories/tasks.py` 寫入（design 決策 8）                                                                                                                                                                                                                                                                                        | 新增                          |

**沿用的 `app/core/` 元件**（依 `backend-modules.mdx` §`core/` 各模組）：

- 授權：`get_current_principal`（第 1、2 步）、`require_permission`、`Authorizer`、`AccessGrant`。
- 兩個 Protocol：`TaskMembershipReader`、`PermissionMatrixProvider`，以及 `MatrixLookup`。
- 錯誤：`PermissionDeniedError`、`NotFoundError`；上限外的格沿用 `PermissionDeniedError`，不新增錯誤。
- 白名單：`permissions.py` 的 `PermissionKey`、`TASK_ROLES`。`PermissionSpec` 與登錄表多了 `ceiling`，屬修改，見上表。
- 資料庫：`db.py` 的 `Base`、`NAMING_CONVENTION`、`UtcDateTime`、`get_db`，以及 `clock.py` 的 `utc_now`。

**新增共用元件搜過什麼**（[agent-rules R1](../../../docs/development/rules/agent-rules.mdx#r1-先搜尋再新增)）：

- `app/core/authz.py`：沒有任務層的回報。
  - `allows_system_role` 只回報一個系統角色在平台層的一格；`_require_cell` 是第 3 步的拒絕版；`MatrixLookup` 是一次讀取的結果。
  - `TaskCells` 不另寫一套規則：`allows` 與 `_require_cell`、`allows_system_role` 呼叫同一個 `_cells_pass`；讀矩陣沿用 `PermissionMatrixProvider.lookup`，`admin` 不改。
- PRD 上限：沒有現成的資料可以沿用，所以在既有的 `PermissionSpec` 加 `ceiling`，不另開檔。
  - `initial` 不是上限：初始值可以比上限窄，專案負責人 ×「以審核員身分審核」在上限內、初始為關（Q2）。
  - `fixed` 也不是上限：目前只有平台層有固定格，任務層上限外的格還不是固定格。
  - `admin` 的 `service/matrix_rules.py` 只擋儲存的五種拒絕，沒有上限；上限放進 `admin` 也不行，因為第 3 步在 `core`，`core` 不 import 模組。
- `app/core/` 其他檔：沒有適合放任務層回報的地方（依 R1 搜過 `app/core/` 每一個檔與 `backend-modules.mdx` §`core/` 各模組）。§`core/` 各模組 寫明「有就擴充、沒有才新開檔案」，所以新元件 `TaskCells`、`task_cells`、`_cells_pass` 仍放在既有的 `authz.py`，不為它們新開檔。
  - 唯一新增的檔是 `authz_types.py`，只放既有的型別（純搬移，B11）：加上新元件後 `authz.py` 會超過 400 計數行，B11 不加 `EXEMPTIONS`。搬出的只有 Protocol 與跨 Protocol 傳遞的值；`require_permission` 與路徑參數 helper 搬出會讓 `authz.py` 為 re-export 在檔尾 import 回來而循環，所以留下（design 決策 5）。若觸發 design 決策 5 的後備方案（`TaskCells` 與公開的 `cells_pass` 一起搬到 `authz_types.py`），以 design 為準。
- `app/modules/`：沒有任何成員資格或任務的查詢，因為 `task` 模組還不存在。
  - `account` 的 `actor_names` 是「一次讀一批、上限 100、超過丟 `ValueError`、空集合不查詢」的前例，`active_roles_by_task` 照它的形狀。
- `tests/`：`FakeTaskMembershipReader` 是測試替身，不能搬進 `app/`；`tests/factories/` 只有 `accounts.py`，沒有任務的工廠。

**用到別的模組時的取用方式**（[ADR-003 D12](../../../docs/development/adr/003-backend-architecture.mdx#d12-跨模組呼叫只走-service-對-service-的公開函式)、[ADR-003 D13](../../../docs/development/adr/003-backend-architecture.mdx#d13-稽核紀錄的-model-與寫入函式放在-core)、[ADR-003 D14](../../../docs/development/adr/003-backend-architecture.mdx#d14-後端業務模組的切分)、[ADR-004 D6](../../../docs/development/adr/004-auth-and-security.mdx#d6-權限矩陣當授權輸入)）：

- 三張表依 `backend-modules.mdx` §預定模組與資料表歸屬 歸 `task`。
- `task` 不 import 其他業務模組；`users` 只以資料庫層的 FK 參照，不 import `account`。沒有新的 `ignore_imports`。
- 任務角色由 `core` 經 Protocol 取得、`app.main` 組裝，契約 `Core does not depend on modules` 不變；矩陣仍經 `admin` 實作的 Protocol。
- 上限只寫在 `core` 的 `permissions.py`，交集只在 `core` 的 `_cells_pass` 做；`admin` 的矩陣提供者照舊回存的值，不必知道上限。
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
    <<tests 授權探測路由 修改>>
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
    +ceiling Mapping~str, bool~
    +allows(roles frozenset~TaskRole~, acting_role TaskRole | None) bool
  }
  class cells_pass {
    <<core.authz 模組層私有函式 新增>>
    +_cells_pass(role_keys frozenset~str~, version int | None, cells Mapping~str, bool~, ceiling Mapping~str, bool~) bool
  }
  class PermissionSpec {
    <<core.permissions 修改 frozen>>
    +key PermissionKey
    +layer PermissionLayer
    +section PermissionSection
    +enabled bool
    +initial Mapping~str, bool~
    +fixed Mapping~str, bool~
    +ceiling Mapping~str, bool~
  }
  class TaskMembershipReader {
    <<Protocol core.authz_types 沿用>>
    +active_roles(db AsyncSession, task_id UUID, user_id UUID) frozenset~TaskRole~
  }
  class PermissionMatrixProvider {
    <<Protocol core.authz_types 沿用>>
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
  Authorizer ..> PermissionSpec : PERMISSION_REGISTRY 取 ceiling
  Authorizer ..> cells_pass : 第 3 步與 allows_system_role
  TaskCells ..> cells_pass : allows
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

`_cells_pass` 是第 3 步唯一的判格規則（Q1），三個呼叫端都經它：

- 回 `True` 的條件：版本列在，`role_keys` 每個角色都有存的格，而且至少一個角色「存的值為開，`ceiling` 也為真」。`ceiling` 裡沒有的角色當成上限外。
- `_require_cell(role_keys, lookup, spec.ceiling)` 在它回 `False` 時丟 `PermissionDeniedError`；`allows_system_role` 直接回它的值。`TaskCells.allows` 先把「沒有生效角色」與「作用角色不在生效角色裡」判成否，其餘以作用角色（有指定時）或全部生效角色呼叫它。
- `ceiling` 取自 `_resolve_spec` 已經查到的 `PermissionSpec`，不多讀資料庫。

授權探測路由多一條讀標準答案的路由，掛 `annotation.annotate` 與 `GroundTruthBarrier`，圖上仍以 `task_probe` 代表全部探測路由。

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
- Q1 的情境與 06-02 規格 PR 新增的驗收列 06-02-S81 是同一個行為（06-02 Q40），所以沿用那一列的名稱。本次只到授權判斷，以探測路由代替任務詳情；那一列怎麼追溯，由 planner 寫 specs 時處理。

每張圖畫到後端回傳為止。走 `require_permission` 的情境，Router 是測試的授權探測路由。一頁回報的情境沒有 Router，畫到回傳給呼叫端的 service 為止，第一個呼叫端是 #730 的任務列表。

| Scenario                                     | 所屬 Requirement（planner 定）                                                                                 | 名稱                  | 圖                                                                                                                                                         |
| :------------------------------------------- | :------------------------------------------------------------------------------------------------------------- | :-------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 任務頁面取聯集                               | 任務頁面取生效角色的允許聯集（既有）                                                                           | 沿用                  | 有；「工作區只依作用角色」「網址參數不能建立身分」走同一條路，只多一個作用角色參數                                                                         |
| 失效的成員身分被拒絕                         | 任務範圍的操作要有生效中的任務成員身分（既有，改成真實資料；已移除與任務已封存明列為沒有生效成員身分，D1、D3） | 沿用                  | 有；「系統管理員沒有任務角色時拿不到任務層的鍵」「換成另一個任務被拒絕」，以及新的「已封存任務的成員一律當成找不到」是同一條路                             |
| 存檔被改壞時授權仍把上限外的格當關           | 判定套用 PRD 上限，上限外的任務層格一律當關（新，Q1）                                                          | 新；與 06-02-S81 同名 | 有；任務層回報的「上限外的格被打開時回報為否」走同一個 `_cells_pass`，見「一頁任務各自回報看不看得了詳情」                                                 |
| 任務層的格關掉後下一次操作被拒               | 矩陣更新後下一次判斷就依新值（既有，補任務層的 Scenario）                                                      | 新                    | 有；「聯集裡每個角色的格都關時拒絕」、任務範圍的「用到的格缺列時拒絕」「待啟用的鍵按認不得的鍵拒絕」同路                                                   |
| 標準答案不經任何角色放行                     | 標準答案不經任何角色放行（既有，前提依 Q1 調整）                                                               | 沿用                  | 有；「格為關的標記員讀標準答案得到 403，回應不含答案」同路，在第 3 步就停                                                                                  |
| 一頁任務各自回報看不看得了詳情               | 回報某個帳號在一批任務的任務層格開關（新）                                                                     | 新                    | 有；「沒有生效成員身分的任務回報為否」「任務層的格缺列或矩陣版本不存在時回報為否」「上限外的格被打開時回報為否」「一頁任務只讀一次成員身分與一次矩陣」同路 |
| 讀不到成員身分或矩陣時請求失敗而不是回報為否 | 同上（新；D4）                                                                                                 | 新                    | 有                                                                                                                                                         |
| 三張表在兩種資料庫都能升級也能還原           | `database-migration` 的新 Requirement                                                                          | 新                    | 有                                                                                                                                                         |
| 任務與第一份設定要在同一個交易寫完           | 同上                                                                                                           | 新                    | 有                                                                                                                                                         |
| 已移除的成員資格不擋同一個角色再加入         | 同上（D1）                                                                                                     | 新                    | 有                                                                                                                                                         |

### Scenario: 任務頁面取聯集

某人在任務 T 同時是審核員與標記員，呼叫需要 `task.detail.view` 的任務 T 範圍操作。審核員那一格存的是開，而且在 PRD 上限內；標記員那一格在上限外（Q1），不論存的值都當關。聯集裡有一格通過，所以操作成功。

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
      Repo->>DB: SELECT task_id, task_role FROM task_membership WHERE user_id = :user AND task_id IN (:tasks) AND membership_status = 'active' AND EXISTS (SELECT 1 FROM task WHERE task.id = task_membership.task_id AND task.archived_at IS NULL)
      DB-->>Repo: reviewer、annotator 兩列
      Reader-->>Authz: {reviewer, annotator}
      Authz->>Matrix: lookup(db, task, task.detail.view, {reviewer, annotator})
      Matrix->>DB: 讀版本列與這兩格（只讀，不快取）
      Matrix-->>Authz: version 為 1，reviewer 存的是開、annotator 存的是關（矩陣存的值）
      Authz->>Authz: _cells_pass(角色, version, cells, spec.ceiling)：兩格都在；reviewer 存的是開而且在上限內，所以通過（annotator 在上限外，不論存的值都當關）；這條路由沒有附加條件
      Authz-->>Perm: AccessGrant（task_roles、effective_roles、matrix_version）
      Perm->>Router: grant
      Router-->>Client: 200 envelope，data 是 {"granted": true}
    end
  end
```

### Scenario: 失效的成員身分被拒絕

任務 T 的幾位使用者各自呼叫需要 `task.detail.view` 的任務 T 範圍操作：成員資格已停用的、仍在邀請中的、已移除的（D1）、從未是成員的、在 T 沒有角色的系統管理員，以及只在另一個任務 U 有角色的人。另外，已封存的任務 A 的專案負責人（成員資格仍是 `active`）呼叫任務 A 範圍的同一個操作（D3）。七個人都回 `404`，與任務不存在同一個回應。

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
  Repo->>DB: 同一個 SELECT：只認 membership_status = 'active'，而且以 EXISTS 子查詢確認任務的 archived_at 為空
  alt 停用、邀請中、已移除、從未是成員、任務不存在、任務已封存，或角色只在別的任務
    DB-->>Repo: 零列
    Reader-->>Authz: 空集合
    Authz-->>Perm: NotFoundError（不讀矩陣，也不跑附加條件）
    Perm-->>Client: 404 NOT_FOUND，message 與不存在的資源相同，data 為 null
  else 有生效角色
    DB-->>Repo: 一到三列
    Reader-->>Authz: 生效角色，往第 3 步（見「任務頁面取聯集」）
  end
  Note over Repo,DB: 已移除只是 membership_status 的另一個值（D1），已封存由 EXISTS 子查詢擋下（D3）。兩者都讀到零列，與不是成員同一個回應，回應分不出原因
```

### Scenario: 存檔被改壞時授權仍把上限外的格當關

矩陣把標記員 × `task.detail.view` 存成開，例如資料被直接改過，或角色設定在 #1022 落地前把它打開。任務 T 只有標記員身分的人呼叫需要 `task.detail.view` 的任務 T 範圍操作，回 `403`，與那一格存成關時同一個回應（Q1）。同一個人呼叫需要 `annotation.annotate` 的操作則成功：那一格在上限內，存的也是開。

```mermaid
sequenceDiagram
  participant Client
  participant Perm as require_permission(key, taskId)
  participant Authz as Authorizer
  participant Reader as TaskRoleReader
  participant Spec as PERMISSION_REGISTRY（core.permissions）
  participant Matrix as AdminPermissionMatrixProvider
  participant Router as 授權探測路由（測試）
  participant DB

  Note over DB: 矩陣把標記員 × task.detail.view 存成開
  Client->>Perm: 任務 T 只有標記員身分的人呼叫任務範圍的操作（cookie，登入已通過）
  Perm->>Authz: authorize(principal, key, db, task_id)
  Authz->>Reader: active_roles(db, task_id, user_id)
  Reader->>DB: 讀生效角色（每次都讀）
  Reader-->>Authz: {annotator}
  Authz->>Spec: _resolve_spec(key)
  Spec-->>Authz: 已啟用的任務層鍵，連同這個鍵的 ceiling（記憶體內，不讀資料庫）
  Authz->>Matrix: lookup(db, task, key, {annotator})
  Matrix->>DB: 讀版本列與這一格
  Matrix-->>Authz: version 為 1，annotator 存的是開（矩陣存的值，不套上限）
  Authz->>Authz: _cells_pass({annotator}, version, cells, spec.ceiling)
  alt key 是 task.detail.view，ceiling 裡 annotator 為否
    Authz-->>Perm: PermissionDeniedError（存的是開也當關，附加條件沒有執行）
    Perm-->>Client: 403 PERMISSION_DENIED，與那一格存成關時同一個回應，不帶鍵、角色、版本，也不說是上限擋下的
  else key 是 annotation.annotate，ceiling 裡 annotator 為是，存的也是開
    Authz-->>Perm: AccessGrant
    Perm->>Router: grant
    Router-->>Client: 200 envelope，data 是 {"granted": true}
  end
```

- 任務層的回報走同一個 `_cells_pass`：上限外的格被打開時，`TaskCells.allows` 也為否，見「一頁任務各自回報看不看得了詳情」。
- 平台層沒有對應的情境：平台層上限外的格都是固定關，資料庫 CHECK 擋得住被改成開。單元測試仍以 `FakePermissionMatrixProvider` 把平台成員 × 系統管理類的格設成開，確認第 3 步與 `allows_system_role` 照樣當關（T8）。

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
    alt 版本列不在、任一生效角色缺列，或沒有任何一格存的是開而且在上限內
      Authz-->>Perm: PermissionDeniedError
      Perm-->>Client: 403 PERMISSION_DENIED，只有固定一句，不帶鍵、角色、任務或版本，附加條件沒有執行
    else 每個生效角色的格都在，而且至少一格存的是開、在上限內
      Authz-->>Perm: AccessGrant
      Perm->>Router: grant
      Router-->>Client: 200 envelope
    end
  end
```

### Scenario: 標準答案不經任何角色放行

四位在任務 T 都有生效成員身分的呼叫者，矩陣是初始狀態：同時是任務 T 專案負責人的系統管理員、專案負責人、審核員與標記員。

- 前三位呼叫需要 `task.detail.view`、宣告會讀標準答案的操作。
- 標記員呼叫需要 `annotation.annotate`、宣告會讀標準答案的操作：`task.detail.view` 在他的上限外（Q1），只有上限內的鍵走得到第 4 步。
- 四人都先通過第 2、3 步（各自呼叫同一個鍵、沒有宣告讀答案的操作會成功），再在第 4 步由 `GroundTruthBarrier` 回 `404`。

既有 Scenario 先把標記員 × `task.detail.view` 改成開，這個前提要拿掉：在 Q1 之下那一格打開也在第 3 步回 `403`，走不到答案隔離。前提的新寫法由 planner 寫 specs 時定，測試的改法見 T8。

```mermaid
sequenceDiagram
  participant Client
  participant Perm as require_permission(key, taskId, GroundTruthBarrier)
  participant Authz as Authorizer
  participant Reader as TaskRoleReader
  participant Matrix as AdminPermissionMatrixProvider
  participant Barrier as GroundTruthBarrier
  participant Router as 授權探測路由（測試）
  participant DB

  Client->>Perm: GET 讀標準答案的探測路由（cookie）：專案負責人與審核員走 task.detail.view 那條，標記員走 annotation.annotate 那條
  Perm->>Authz: authorize(principal, key, db, task_id, conditions=(GroundTruthBarrier,))
  Authz->>Reader: active_roles(db, task_id, user_id)
  Reader->>DB: 讀生效角色
  alt 沒有生效角色
    Authz-->>Perm: NotFoundError（第 2 步）
    Perm-->>Client: 404 NOT_FOUND
  else 有生效角色
    Authz->>Matrix: lookup(db, task, key, 生效角色)
    Matrix->>DB: 讀版本列與格
    alt 版本列不在、缺列，或沒有任何一格存的是開而且在上限內
      Authz-->>Perm: PermissionDeniedError（第 3 步，附加條件沒有執行）
      Perm-->>Client: 403 PERMISSION_DENIED
    else 格通過
      Authz->>Barrier: check(context, db)
      Barrier-->>Authz: NotFoundError（對任何角色都一樣，沒有任何設定能打開）
      Authz-->>Perm: NotFoundError（第 4 步）
      Perm-->>Client: 404 NOT_FOUND，message 與不存在的資源相同
    end
  end
  Note over Perm,Router: 路由本身永遠不會執行。三種回應的 data 都是 null，序列化後不含答案的值、answer、groundTruth、isTestItem 或任務識別碼
```

### Scenario: 一頁任務各自回報看不看得了詳情

呼叫端的 service 手上有一頁任務（至多 100 個），要每一列一個「看不看得了詳情」的布林：

- 有生效角色，而且至少一個生效角色在 `task.detail.view` 的格存的是開、也在上限內的列為真。
- 沒有生效角色的列為否：例如沒有任務角色的系統管理員，或只有停用、邀請中、已移除的資格。
- 只有標記員角色的列一律為否：標記員 × `task.detail.view` 在上限外（Q1），存的值是開也一樣。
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
    Authz-->>Caller: TaskCells（version、存在的格，以及這個鍵的 ceiling）
  end
  loop 這一頁的每個任務
    Caller->>Caller: cells.allows(roles[task_id])：_cells_pass 取存的值與上限的交集，得到布林，不分原因
  end
  Note over Caller: 一頁至多 100 列，多出的讀取固定是成員身分 1 次、矩陣 2 次（版本列與格），不隨列數增加
```

### Scenario: 讀不到成員身分或矩陣時請求失敗而不是回報為否

同一個回報過程中，讀成員身分或讀矩陣的那一次因資料庫錯誤失敗。整個請求以伺服器錯誤失敗，不把任何一列回報成「看不了」。這依 D4 定案，比照平台層的 `allows_system_role`；#730 的列表因此整頁走 03-01 §業務流程「進到任務列表」E1 的載入失敗。

```mermaid
sequenceDiagram
  participant Client
  participant Router as 呼叫端的 router（測試時為 tests/authz_probe.py 的探測路由，design 決策 13）
  participant Caller as 呼叫端的 service
  participant Reader as TaskRoleReader
  participant Authz as Authorizer
  participant DB

  Client->>Router: 讀一頁的請求（授權已通過）
  Router->>Caller: 呼叫
  Caller->>Reader: active_roles_by_task(...)（探測路由依序呼叫它與 task_cells）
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
  Router-->>Client: 5xx 錯誤外層（core 的錯誤外層與 UnhandledExceptionMiddleware；探測路由回 500 INTERNAL_ERROR），data 為 null，沒有回覆帶「看不了」的 200
```

### Scenario: 三張表在兩種資料庫都能升級也能還原

`alembic upgrade head`、`downgrade 504d4e0682a9`（降回任務組之前的 head）、再 `upgrade head` 在 SQLite 與 PostgreSQL 都成功，其他表與資料不受影響。三張表有資料時 downgrade 也不出錯。

```mermaid
sequenceDiagram
  participant A as alembic
  participant M as task 組的 migration
  participant DB

  A->>M: upgrade
  alt PostgreSQL
    M->>DB: CREATE TABLE task（九欄、PK、兩個指向 users 的 FK、三個 CHECK、ix_task_updated_at_id），先不加複合 FK
    M->>DB: CREATE TABLE task_config_version（FK 指向 task、兩個 UNIQUE、CHECK）
    M->>DB: CREATE TABLE task_membership（兩個 FK、兩個 CHECK，membership_status 收四個值）
    M->>DB: ALTER TABLE task ADD CONSTRAINT fk_task_id_task_config_version … DEFERRABLE INITIALLY DEFERRED
  else SQLite
    M->>DB: CREATE TABLE task（同上，複合 FK 直接寫在建表裡，SQLite 允許指向還沒建立的表）
    M->>DB: CREATE TABLE task_config_version
    M->>DB: CREATE TABLE task_membership
  end
  M->>DB: 兩種資料庫都建 ix_task_membership_user_status，以及部分唯一索引 ix_task_membership_task_user_role_not_removed（只算 membership_status 不是 removed 的列）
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
  W->>DB: INSERT task 並 flush（current_config_version_id 指向還沒寫的版本，延後的複合 FK 先不檢查）
  W->>DB: INSERT task_config_version（task_id 指向已 flush 的任務，這個 FK 立即檢查並通過）
  W->>DB: INSERT task_membership（例如建立者的 project_leader、active）
  W->>DB: COMMIT
  alt 版本沒寫，或 (task.id, current_config_version_id) 對不到同一個任務的版本
    DB-->>W: 提交失敗（延後的複合 FK），整筆 rollback，三張表都沒有新列
  else 兩邊都在，而且屬於同一個任務
    DB-->>W: 提交成功
  end
```

`Task` 與 `TaskConfigVersion` 之間沒有 relationship，ORM 的工作單元不會替兩者排插入順序；`use_alter=True` 也不會讓 ORM 先寫 `task`（實測會先寫 `task_config_version`，被立即檢查的 `task_id` FK 擋下）。因此寫入方要在同一個交易裡先 `flush` 任務、再加入設定版本，與上圖相同；工廠 `add_task` 就是這樣寫，`Task` model 的 docstring 也照實說明。之後 03-02 建立任務的實作要照這個順序。

### Scenario: 已移除的成員資格不擋同一個角色再加入

同一個任務、同一個人、同一個角色，可以有一列已移除的資格加一列未移除的；未移除的只能有一列（D1）。本次的寫入方是測試工廠，之後是 03-03 成員管理（#766）的移除與重新加入。

```mermaid
sequenceDiagram
  participant W as 寫入方（本次是 tests/factories/tasks.py）
  participant DB

  W->>DB: INSERT task_membership（任務 T、使用者 U、reviewer、removed）
  W->>DB: INSERT task_membership（任務 T、使用者 U、reviewer、active）
  DB-->>W: 成功：部分唯一索引只算 membership_status 不是 removed 的列
  W->>DB: 再 INSERT 一列（任務 T、使用者 U、reviewer、invited）
  DB-->>W: IntegrityError（ix_task_membership_task_user_role_not_removed），這一筆 rollback
  Note over W,DB: 兩種資料庫行為相同。讀取端只認 active 而且任務未封存，removed 那一列永遠讀不到
```

## 成員資格的狀態

本次只讀成員資格，不實作任何轉換；轉換屬 #766（03-03 成員管理），建立者那一筆屬 03-02。下圖只說明讀取端怎麼看每種狀態：只有 `active` 算生效，而且任務沒有封存（D3）。

```mermaid
stateDiagram-v2
  [*] --> invited : 以 Email 邀請（03-03）
  [*] --> active : 建立任務時的專案負責人（03-02）
  invited --> active : 受邀者登入後（交接點未決，屬 03-03 成員管理）
  active --> disabled : 停用（03-03）
  disabled --> active : 啟用（03-03）
  invited --> removed : 移除（03-03）
  active --> removed : 移除
  disabled --> removed : 移除
  removed --> [*]
  note right of active : 只有 active 而且任務未封存才算生效
  note right of removed : 保留那一列（D1），同一個角色再加入是新的一列，不從 removed 轉回
```

- `removed` 是 `membership_status` 的第四個允許值（D1），不是畫面上的狀態。移除不刪列，因為之後以成員資格記操作者的各表都以 RESTRICT 指向它；再加入是新的一列，部分唯一索引只算未移除的列（見「已移除的成員資格不擋同一個角色再加入」）。
- 任務已封存時，不論成員資格是哪一種狀態都不算生效（D3）。這是讀取端的條件，不是成員資格的轉換，封存也不改任何一列成員資格。
- 每筆成員資格都對到一個帳號（D2）。以 Email 邀請還沒有帳號的人怎麼記、用「搜尋平台成員」加入時的起始狀態、專案負責人能不能停用或移除自己，都交 #766（D2、D8）。
- 不論哪一種轉換或起始狀態，讀取端都只看 `active` 與任務未封存、每次重讀，本設計不必跟著改。

## 常駐文件異動

- 常駐文件：
  - `docs/diagrams/architecture/backend-modules.mdx`
  - `docs/diagrams/architecture/error-codes.mdx`
  - `docs/diagrams/architecture/endpoint-authorization.mdx`
- 字典與 ER 見下一節。
- 分兩次提交：ee47613a 依原設計先改，47371747 依 clarification 的 Q1、Q2、D1、D3 回修。下面先列 47371747 實際改了什麼，再列 ee47613a 改過、47371747 沒有再動的部分；兩張表合起來就是本 change 對 `main` 的常駐文件異動。
- 正文只寫現況；依據寫在各文件的決策紀錄，三份都是 2026-12-10 一列，標「規劃，待實作後依程式校正」。

**47371747：依 clarification 回修**

| 文件                         | 節                             | 異動     | 摘要                                                                                                                                                                                                                                                                                                            |
| :--------------------------- | :----------------------------- | :------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `backend-modules.mdx`        | §admin 的「授權第 3 步讀矩陣」 | 修改     | Sequence 圖：`MatrixLookup` 的值註明是矩陣存的值；`Authorizer` 每一格先與 `PermissionSpec.ceiling` 取交集，再判斷版本列、缺列與全部為關（Q1）                                                                                                                                                                   |
| `backend-modules.mdx`        | §task 開頭                     | 修改     | 「生效中」加上任務沒有封存：已移除與已封存任務的成員都讀不到角色，已封存的任務在任務範圍內與不存在相同，之後的復原封存要走平台層的授權（D1、D3）                                                                                                                                                                |
| `backend-modules.mdx`        | §task 的分層表                 | 修改     | Repository 列：`active_membership` 加 `EXISTS` 子查詢確認任務的 `archived_at` 為空（D3）。Models 列：`membership_status` 的 CHECK 由 `MEMBERSHIP_STATUSES` 的四個值推出，唯一限制改成部分唯一索引 `ix_task_membership_task_user_role_not_removed`（D1）                                                         |
| `backend-modules.mdx`        | §task 的主要情境               | 修改     | 「授權第 2 步讀生效中的任務角色」：SELECT 加 `EXISTS`，零列的情形加已移除與已封存。「一次判一頁任務的任務層格」：`TaskCells` 帶這個鍵的 PRD 上限，圖後說明改成與第 3 步呼叫同一個判格函式（Q1、D1、D3）                                                                                                         |
| `backend-modules.mdx`        | §`core/` 各模組                | 修改     | `permissions.py` 列：`PermissionSpec` 加 `ceiling`，上限逐鍵明寫、不由初始值或固定格推出，平台層在上限外的格都是固定關（Q1、Q2）。`authz.py` 列：第 3 步、`allows_system_role`、`TaskCells.allows` 共用一個判格函式，取矩陣存的值與上限的交集（Q1）；名稱欄改成「定義在 `authz_types.py` 的型別由它 re-export」 |
| `backend-modules.mdx`        | §新增業務模組的檢查清單        | 修改     | 新的權限鍵要逐格寫明 `ceiling`；任務範圍的端點不必再宣告封存的條件（Q1、D3）                                                                                                                                                                                                                                    |
| `backend-modules.mdx`        | §測試輔助                      | 修改     | `authz_probe.py` 列：讀標準答案的路由變成 `task.detail.view` 與 `annotation.annotate` 兩條，標記員用他在上限內的鍵走到第 4 步（Q1）                                                                                                                                                                             |
| `backend-modules.mdx`        | §已知限制                      | 新增一列 | 「角色設定還擋不住 PRD 上限外的任務層格」：判定一律當關，畫面仍打得開；規格改成固定關之後，已存成開的格要附資料修正；解除條件是 06-02 的規格修改與角色設定跟進的 change（#1022）（Q1）                                                                                                                          |
| `backend-modules.mdx`        | §決策紀錄                      | 修改     | 2026-12-10 那一列補上 `removed`、任務未封存、`ceiling` 與共用判格函式，以及新的已知限制                                                                                                                                                                                                                         |
| `error-codes.mdx`            | §通用碼                        | 修改     | `NOT_FOUND`：授權第 2 步加上成員資格已移除與任務已封存，與不是成員同一個回應（D1、D3）。`PERMISSION_DENIED`：第 3 步改成「與 PRD 權限矩陣的上限取交集後全部為關」（Q1）。沒有新的錯誤碼或訊息鍵，訊息不變                                                                                                       |
| `error-codes.mdx`            | §決策紀錄                      | 新增一列 | 2026-12-10，上面兩個觸發條件的異動                                                                                                                                                                                                                                                                              |
| `endpoint-authorization.mdx` | §不在本表的路徑                | 修改     | 授權探測路由的矩陣存的值先與 PRD 上限取交集；讀標準答案的路由變成兩條，第 3 步的拒絕多了「在 PRD 上限外」（Q1）                                                                                                                                                                                                 |
| `endpoint-authorization.mdx` | §決策紀錄                      | 修改     | 2026-12-10 那一列補上上限與第二條讀標準答案的路由；§端點 仍不變                                                                                                                                                                                                                                                 |
| 字典、ER                     | `task_membership`、§待決       | 修改     | 見「資料模型異動」（D1、D2）                                                                                                                                                                                                                                                                                    |

**ee47613a：規劃時先改、47371747 沒有再動的部分**

| 文件                         | 節                       | 異動     | 摘要                                                                                                                                                                                                                           |
| :--------------------------- | :----------------------- | :------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `backend-modules.mdx`        | §模組一覽                | 修改     | 開頭的模組清單與表格加 `task`：沒有端點，提供任務成員身分給授權依賴                                                                                                                                                            |
| `backend-modules.mdx`        | §預定模組與資料表歸屬    | 修改     | 開頭改成「看現況欄」；`task` 列改成部分有程式（三張表與任務成員身分讀取，沒有端點）                                                                                                                                            |
| `backend-modules.mdx`        | §task                    | 新增     | 這一節本身：分層表的其餘各列、Class 圖，以及兩張主要 Sequence 圖（47371747 改過的部分見上表）                                                                                                                                  |
| `backend-modules.mdx`        | §目錄                    | 修改     | `alembic/versions/` 加 task 組三張表；`tests/factories/` 加 `tasks.py`                                                                                                                                                         |
| `backend-modules.mdx`        | §`core/` 各模組          | 修改     | `authz.py` 一列加 `task_cells`、`TaskCells`，並寫出兩個 Protocol 的實作者；名稱欄把 `AccessGrant`、`AccessContext`、`MatrixLookup`、`ConditionKind` 與三個 Protocol 改寫成「定義在 `authz_types.py`，由 `authz.py` re-export」 |
| `backend-modules.mdx`        | §`core/` 各模組          | 新增一列 | `authz_types.py`：既有的 Protocol 與值型別，純搬移（B11），由 `authz.py` re-export，呼叫端不改 import                                                                                                                          |
| `backend-modules.mdx`        | §app factory 與 lifespan | 修改     | 步驟 1b 把 `TaskRoleReader` 放進 `app.state.task_membership_reader`                                                                                                                                                            |
| `backend-modules.mdx`        | §資料庫雙層              | 修改     | 加「延後的 FK」一列：依資料庫分兩條路的建法與 downgrade、NO ACTION、model 的 `use_alter`，以及不用 batch 重建的理由                                                                                                            |
| `backend-modules.mdx`        | §新增業務模組的檢查清單  | 修改     | 成員身分一項改成「只宣告 `task_id_param`」，並寫出一次判多個任務的做法                                                                                                                                                         |
| `backend-modules.mdx`        | §測試輔助                | 修改     | 加 `factories/tasks.py`；改寫 `support/authz.py` 的用途（單元測試用替身，整合測試用真實資料）                                                                                                                                  |
| `backend-modules.mdx`        | §已知限制                | 修改     | 授權那一列只剩第 4 步的業務條件與正式的任務範圍端點；平台層端點的列舉補上 `admin`、`dashboard`                                                                                                                                 |
| `backend-modules.mdx`        | §決策紀錄                | 新增一列 | 2026-12-10 那一列本身                                                                                                                                                                                                          |
| `endpoint-authorization.mdx` | §不在本表的路徑          | 修改     | 授權探測路由的任務範圍判斷改讀資料庫裡的成員資格                                                                                                                                                                               |
| `endpoint-authorization.mdx` | §已知限制                | 修改     | 「沒有實作者，一律 `500`」改成只剩任務範圍的正式端點與第 4 步業務條件的資料來源                                                                                                                                                |
| `endpoint-authorization.mdx` | §決策紀錄                | 新增一列 | 2026-12-10 那一列本身                                                                                                                                                                                                          |

## 資料模型異動

- 字典：`docs/diagrams/architecture/data-table-dictionary.mdx`
- ER：`docs/diagrams/architecture/database-schema.er.json`
- 檢查：字典先改、ER 再同步，之後跑 `node scripts/check-er-data.mjs`（即 `pnpm check:er`）並通過。47371747 依 D1、D2 再改一次字典與 ER，重跑仍通過。表、欄與單欄 FK 的數目不變（46、392、43）。
- 已落地標記不在規劃時加：`dba` 依實作的 revision 在三張表標題下加 `**已落地**`，`task` 那一行同時註明只落地第一批九欄；已落地張數 14 → 17。
- `database-migration` 的載入底線與 `backend/tests/support/db_comments.py` 的 `LANDED_TABLES` 也到 17 張：補上 #942 已落地的 `user_deletion_request`，再加本單三張（D12）。

字典與 ER 這次改的地方。#730 分支先前規劃的五處由本單帶進 `main`，其餘是本單的設計；`task_membership` 的狀態值與唯一限制依 D1 定案（47371747）：

| 表                    | 異動                     | 欄位／索引                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | 波及的表（依字典 FK 與被參照）                                                                                                                                                                       | Alembic migration 可逆                                            | SQLite 與 PostgreSQL 的差異                                                                                                                                                          |
| :-------------------- | :----------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `task`                | 新建（分批，第一批九欄） | 九欄：`id`、`created_by_user_id`、`current_config_version_id`、`name`、`status`、`archived_at`、`archived_by_user_id`、`created_at`、`updated_at`。PK `pk_task`；FK `fk_task_created_by_user_id_users`、`fk_task_archived_by_user_id_users`（RESTRICT）；延後複合 FK `fk_task_id_task_config_version`（NO ACTION，`DEFERRABLE INITIALLY DEFERRED`）；CHECK 建議名 `ck_task_status_allowed`（五個值，字典已寫明）、`ck_task_name_length`（`length(name) <= 100`）、`ck_task_archived_pair`；索引 `ix_task_updated_at_id (updated_at, id)` | 指向 `users`（`users` 不改）。被 `task_config_version`、`task_membership` 參照；之後被 `task_guideline_version`、`task_reviewer_roster_member`、`run` 組各表參照；`audit_events.task_id` 目前沒有 FK | 可逆：`downgrade` 刪表，表內資料不保留，這是建表 migration 的常態 | 複合 FK 的建法與 downgrade 分兩條路（見「三張表在兩種資料庫都能升級也能還原」）。`varchar(100)` 在 SQLite 不檢查長度，所以另加長度 CHECK。時間欄用 `UtcDateTime`，SQLite 存 UTC 文字 |
| `task_config_version` | 新建（整張）             | 六欄。PK；FK `fk_task_config_version_task_id_task`（RESTRICT）；UNIQUE `uq_task_config_version_task_id_version_no` 與 `uq_task_config_version_task_id_id`（後者是複合 FK 的父鍵，字典新寫明）；CHECK `version_no >= 1`。`config_payload` 的型別依 ADR-003 D7 改成 `jsonb`（D10）；`outputs[]` 的每一項定為輸出類型清單的 key                                                                                                                                                                                                             | 指向 `task`，也被 `task` 的複合 FK 參照（循環）                                                                                                                                                      | 可逆                                                              | `config_payload` 在 PostgreSQL 是 `jsonb`、SQLite 是 JSON 文字。兩個 UNIQUE 的第一欄都是 `task_id`，命名慣例只取第一欄會撞名，所以明寫名稱。`char(64)` 在 SQLite 不檢查長度          |
| `task_membership`     | 新建（整張）             | 八欄。PK；FK `fk_task_membership_task_id_task`、`fk_task_membership_user_id_users`（RESTRICT）；部分唯一索引 `ix_task_membership_task_user_role_not_removed (task_id, user_id, task_role) WHERE membership_status <> 'removed'`（D1）；CHECK：`task_role` 限三種（值等於 `core.permissions.TASK_ROLES`）、`membership_status` 限 `invited`／`active`／`disabled`／`removed`；索引 `ix_task_membership_user_status (user_id, membership_status)`                                                                                          | 指向 `task`、`users`。之後被 `task_reviewer_roster_member`（複合 FK）以及 run、annotation、review、work 各組以成員資格記操作者的表參照；移除不刪列，所以這些 RESTRICT 不會擋住移除                   | 可逆：`downgrade` 連同兩個索引刪表                                | 部分唯一索引兩種資料庫都支援，model 以 `postgresql_where` 與 `sqlite_where` 寫同一個條件，前例是 `users` 的 `is_seeder`；其餘沒有差異                                                |

clarification 定案後的資料模型（`dba` 照這一版寫 migration）：

| 決議 | 定案                                             | 資料模型                                                                                                                                                                                                                     |
| :--- | :----------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1   | 保留那一列、標 `removed`，唯一限制只算未移除的列 | `membership_status` 的 CHECK 加 `removed`；唯一 `(task_id, user_id, task_role)` 換成部分唯一索引 `ix_task_membership_task_user_role_not_removed`；字典的欄位、說明段與決策紀錄，以及 ER 的兩欄 note 與表說明已改（47371747） |
| D2   | 照字典，`user_id` 必填                           | 沒有欄位異動。字典 §待決 第 4 列改寫成只剩「以 Email 邀請還沒有帳號的人」，交 03-03 成員管理的 change（#766），需要時另建邀請表                                                                                              |
| D3   | 共用判定處理封存                                 | 沒有欄位異動；`active_membership` 多一個 `EXISTS` 子查詢（`task.archived_at IS NULL`），以 `task` 的 PK 對到一列，不另加索引                                                                                                 |
| D10  | `config_payload` 用 JSONB                        | ee47613a 已把字典與 ER 改成 `jsonb`；model 用 `JSON().with_variant(JSONB(), "postgresql")`                                                                                                                                   |
| D12  | 已落地底線 17 張                                 | 見本節開頭；底線與 `LANDED_TABLES` 的修改由 planner 排進 tasks                                                                                                                                                               |

種子的分工：

- `tests/factories/tasks.py` 由本單新增，單元與整合測試用。
- e2e 的 `e2e/shared/task_db.py` 屬 #730。
- migration 不寫任何正式資料。

## 給使用者的介面說明

本次改到 `app/core/authz.py` 與 `app/core/permissions.py`，並把 `authz.py` 既有的型別純搬移到新檔 `app/core/authz_types.py`（B11）。呼叫端一律從 `app.core.authz` import，`authz_types` 是內部檔、不直接 import；搬移前後 `from app.core.authz import …` 都不改。`TaskRoleReader` 是 `core` 定義的 Protocol 的實作，一併說明。

**`PermissionSpec.ceiling` 與第 3 步的上限（`_cells_pass`）**

| 項目                     | 說明                                                                                                                                                                                                                                                                                     |
| :----------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 例外：拒絕還是故障       | 不新增例外。上限外的格在第 3 步丟既有的 `PermissionDeniedError`（`403`），與格存成關同一個回應，屬拒絕、不是伺服器故障；訊息不說是上限擋下的。`allows_system_role` 與 `TaskCells.allows` 回 `False`。`_cells_pass` 是純函式，不丟例外；登錄表在 import 時建好，本身也不丟例外            |
| 同步或 async             | `ceiling` 是唯讀 `Mapping`，取交集在 `_cells_pass` 裡做，同步、不做 I/O，不多讀資料庫                                                                                                                                                                                                    |
| 失敗後誰重試或清理       | 不寫任何東西，沒有要清理的。上限外的格被存成開時，要修的是矩陣的資料（規格改成固定關之後，由角色設定跟進的 change 附資料修正），判定這一側不必做什麼                                                                                                                                     |
| 生命週期與可跨越的邊界   | 登錄表在 process 內不變，跨請求共用，worker 也能讀。上限只能改程式、經審查才變，不能從資料庫或請求改。矩陣存的值仍每次重讀，上限不快取任何資料庫的值                                                                                                                                     |
| 下一個已知呼叫者怎麼呼叫 | 每個掛 `require_permission` 的端點經第 3 步自動套用，不必另寫；`allows_system_role` 與 `TaskCells.allows` 也一樣。新的權限鍵加進 `permissions.py` 時，`_system`、`_task` 的 `ceiling` 是必填參數，要逐格寫出。#1022 讓角色設定擋上限外的格時，那些格要與這裡的 `ceiling` 是同一組（T11） |

**`Authorizer.task_cells(key, db) -> TaskCells` 與 `TaskCells.allows(roles, *, acting_role=None) -> bool`**

| 項目                     | 說明                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| :----------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 例外：拒絕還是故障       | 不丟任何「拒絕」。下列情形都回一律為否的 `TaskCells`，或讓 `allows` 回 `False`：鍵不在白名單、待啟用、不是任務層；版本列不在；生效角色缺列；沒有任何一格「存的值為開而且在上限內」，包括上限外的格被存成開；沒有生效角色；作用角色不在生效角色裡。`PermissionMatrixProvider.lookup`（`admin` 的實作）丟的例外，例如資料庫故障，原樣往上傳，屬伺服器故障，呼叫端不得接住後改成「為否」。`allows` 是純函式、不丟例外；`roles` 裡若有不是任務角色的值，那個值沒有格，結果為否                                                                                         |
| 同步或 async             | `task_cells` 是 async，一次呼叫讀兩次資料庫（版本列，以及這個鍵的三格）。`allows` 是同步純函式、不做 I/O，可以放在迴圈裡逐列呼叫                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 失敗後誰重試或清理       | 不寫任何東西，沒有要清理的，也不重試。讀取失敗時請求失敗，`get_db` 在例外時 rollback；要不要再試由使用者在畫面上決定                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 生命週期與可跨越的邊界   | `TaskCells` 是 frozen dataclass，只代表「這個請求讀到的矩陣」，`ceiling` 是從登錄表帶進來的唯讀對照：不跨請求保存，不放進 `app.state` 或模組層全域，也不序列化進任何回應（`cells`、`version` 與 `ceiling` 都不得出現在 payload）。它讀的是請求的 `AsyncSession`，不給 worker 的同步 session 用。`roles` 必須是這個請求讀到的生效角色（`TaskRoleReader` 的結果或 `AccessGrant.task_roles`），不得取自請求參數                                                                                                                                                       |
| 下一個已知呼叫者怎麼呼叫 | #730 的 `TaskListService.list_tasks` 讀完一頁之後，先以 `TaskRoleReader().active_roles_by_task(db, 這一頁的任務 ID, principal.user_id)` 一次讀生效角色（同模組，直接呼叫），再以 `await authorizer.task_cells(PermissionKey.TASK_DETAIL_VIEW, db)` 讀一次格，逐列 `cells.allows(roles[task_id])` 得到 `canViewDetail`，只有標記員角色的列一律為否（Q1）；同一份角色也拿來算 `canDelete`。之後 #763 的任務詳情先掛 `require_permission(TASK_DETAIL_VIEW, task_id_param="taskId")`，各分頁與按鈕「可不可用」再對各個鍵呼叫 `task_cells`，角色取自 `grant.task_roles` |

**`TaskRoleReader.active_roles(db, task_id, user_id)` 與 `active_roles_by_task(db, task_ids, user_id)`**

| 項目                     | 說明                                                                                                                                                                                                                                                                                   |
| :----------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 例外：拒絕還是故障       | `active_roles_by_task` 收到超過 `MAX_TASK_IDS`（100）個任務時丟 `ValueError`。這是呼叫端的程式錯誤，屬伺服器故障（`500`），不是使用者能修正的拒絕。資料庫故障原樣往上傳。查不到角色不是例外，回空集合（已移除、已封存也一樣，D1、D3）：`authorize` 把它轉成 `404`，`allows` 把它當成否 |
| 同步或 async             | 兩個方法都是 async，一次呼叫一個 `SELECT`；空集合不查詢                                                                                                                                                                                                                                |
| 失敗後誰重試或清理       | 只讀，不 commit，沒有要清理的                                                                                                                                                                                                                                                          |
| 生命週期與可跨越的邊界   | 物件沒有狀態：`create_app` 建一個實例放進 `app.state.task_membership_reader`，所有請求共用。每次呼叫用傳入的 session，不保存 session 或結果，也不快取（S3）。只用在 API 的 async session；worker 需要時另開同步的讀法                                                                  |
| 下一個已知呼叫者怎麼呼叫 | `Authorizer.authorize` 的第 2b 步：每個宣告 `task_id_param` 的端點都經它，第一個正式端點是 #763 的任務詳情。#730 在同模組直接呼叫 `active_roles_by_task`。其他模組經 `task` service 的公開函式呼叫（ADR-003 D12），各加一條 `ignore_imports`                                           |

## 權限檢查點

授權依 [security-agent-rules S3](../../../docs/development/rules/security-agent-rules.mdx#s3-授權的四段順序) 的四段順序。兩種用法用同一套規則：

| 步驟                      | 任務範圍的操作（`require_permission(key, task_id_param=…)`）                                                                                                                             | 一頁任務的回報（`active_roles_by_task` 加 `task_cells`）                                                                |
| :------------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------- |
| 1 登入者與帳號狀態        | `get_current_principal`：cookie、帳號啟用、`credential_version`，沿用                                                                                                                    | 呼叫端自己的端點已經做完                                                                                                |
| 2 系統角色與任務成員身分  | 系統角色取自資料庫，不參與任務層。`TaskRoleReader.active_roles` 只認 `active` 而且任務未封存（D3）：空集合（含已移除、已封存），或作用角色不在其中，回 `404 NOT_FOUND`，與任務不存在相同 | `active_roles_by_task` 走同一個查詢；空集合的那一列為否                                                                 |
| 3 permission key 與矩陣格 | 鍵在白名單且已啟用、層級是任務層、版本列在、每個生效角色的格都在，而且至少一格「存的值為開，同時在 PRD 上限內」（Q1）；任一不成立回 `403 PERMISSION_DENIED`                              | 同一個 `_cells_pass`；任一不成立為否，不拒絕                                                                            |
| 4 附加條件                | 端點宣告的條件依序執行；讀標準答案由 `GroundTruthBarrier` 對所有人回 `404`。標記員能走到這一步的鍵只有上限內的 `annotation.annotate`                                                     | 回報不含第 4 步。各功能的資源條件（狀態、指派、審核者身分、資料集可見性）由功能自己檢查；回報為真，不代表能碰那一筆資料 |

- **不超出 PRD §權限矩陣**：判定本身守住上限（Q1）。
  - 不新增權限鍵，不改任何格的值，也不放寬任何角色；系統角色不隱含任務角色，沒有任務角色的系統管理員在第 2 步就不通過。
  - 第 3 步取矩陣存的值與 `PermissionSpec.ceiling` 的交集，角色設定把上限外的格打開也不生效。
  - 06-02 的規格 PR 把任務層上限外的格改成固定關（06-02 Q40），角色設定在 #1022 跟進；兩者落地之後交集仍保留，作為縱深防禦。在那之前，角色設定頁打得開這些格，但判定不放行（`backend-modules.mdx` §已知限制）。
- **每次重讀**：系統角色、成員身分與矩陣每次請求都讀，不快取（S3、ADR-004 D6）。上限是程式裡的登錄表，不是資料，不從資料庫讀。

**PRD 上限（`PermissionSpec.ceiling`）**

判準照 06-02 規格 PR 的 §固定格不能改 第 6、7 條（06-02 Q40、Q41）：鍵對到 PRD §權限矩陣 的那一列，給這個角色的是 `—`，或沒有這個鍵對到的字母，就在上限外。任務層 14 個鍵 × 3 個任務角色共 42 格，上限外 23 格、上限內 19 格：

| 任務層的鍵                                | 專案負責人         | 審核員          | 標記員 |
| :---------------------------------------- | :----------------- | :-------------- | :----- |
| `task.detail.view`                        | 內                 | 內              | 外     |
| `task.detail.edit`                        | 內                 | 外              | 外     |
| `task.members.manage`                     | 內                 | 外              | 外     |
| `task.lifecycle.manage`（待啟用）         | 內                 | 外              | 外     |
| `task.delete`（待啟用）                   | 內                 | 外              | 外     |
| `annotation.annotate`                     | 外                 | 外              | 內     |
| `annotation.review`                       | 內（Q2，初始為關） | 內              | 外     |
| `annotation.exception.resolve`（待啟用）  | 內                 | 外（06-02 Q40） | 外     |
| `annotation.dispute.adjudicate`（待啟用） | 內                 | 外（06-02 Q40） | 外     |
| `dataset.stats.view`                      | 內                 | 內              | 外     |
| `dataset.quality.view`                    | 內                 | 內              | 外     |
| `dataset.export`                          | 內                 | 外              | 外     |
| `dataset.ingestion.view`                  | 內                 | 內              | 外     |
| `dataset.ingestion.create`                | 內                 | 外              | 外     |

- 已啟用的 10 個鍵佔上限外 15 格，與 `system-analysis.md` §涉及的角色與權限 標 ＊ 的格相同；待啟用的 4 個鍵佔 8 格，待啟用的鍵在第 3 步前就按認不得的鍵拒絕，所以這 8 格目前不改變任何結果。
- 專案負責人 ×「以審核員身分審核」在上限內、初始為關（Q2）：`ceiling` 不能由 `initial` 推出，就是因為這一格。
- 審核員 ×「處置最終例外」「裁定爭議」在上限外（06-02 Q40）：PRD 給審核員的 `R/E` 由「以審核員身分審核」承接，這兩個鍵對到的是專案負責人只用在最終例外池的 `E`。
- 平台層 10 個鍵 × 2 個系統角色共 20 格：平台成員 × 五個系統管理類的鍵（`admin.*`，含待啟用的 `admin.platform_overview.view`）在上限外，正好是固定關的格；其餘 15 格都在上限內。
- 每一格的初始值都在上限內；這幾條由單元測試守住（T8）。
- **欄位遮蔽**：本次沒有任何回應，所以沒有要遮蔽的欄位。生效角色、`TaskCells`、矩陣版本與上限都只在後端程式裡用，不進回應。#730 只把布林 `canViewDetail` 放進回應，不帶原因、角色或鍵，被上限擋下的列也一樣（03-01 §點任務進入任務詳情 第 3 條）。
- **測試集答案不外露**（Hard Rule 6、S5、S6）：
  - 標記員在任務層上限內的鍵只有 `annotation.annotate`。他進不了任務詳情與統計，角色設定把那些格打開也一樣（Q1）；讀標準答案的操作對他與其他角色一樣，在第 4 步回 `404`（見「標準答案不經任何角色放行」）。
  - 三張表都不存標準答案或測試集辨識資訊：
    - `task`：名稱、狀態、封存。
    - `task_config_version.config_payload`：任務設定，例如大分類、輸入類型、輸出類型、欄位用途。其中「用途是輸出的欄位」是建立者公開給標記員的預標記，不是答案（03-02 §從資料集帶入預設值 的警示）。
    - `task_membership`：角色與狀態。
  - 標準答案在 `dataset_item_private`，只有計分程序讀得到；本次不碰那張表。
  - 03-02 之後擴充 `config_payload` 時也不得放入答案，由那張單的審查把關。
- **任務設定驅動**（Hard Rule 5）：沒有任何依任務類型的分支。`config_payload` 是 JSON；五個任務狀態是 PRD 的共用狀態機，不是任務類型。

## 技術待決問題與風險

| #   | 問題                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | 處理方式                                                                                                                                                                                                                                                                                        |
| :-- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| T1  | **`config_payload` 是 `json` 還是 `jsonb`**：字典原本寫 `json`，#730 system-design 的 T2 也照 `json` 分析；[ADR-003 D7](../../../docs/development/adr/003-backend-architecture.mdx#d7-資料庫分兩層) 與 architecture §資料庫雙層 寫「任務設定存成 JSONB（Lite 層為 SQLite JSON）」。AGENTS.md 的順序是 ADR 先於常駐文件，所以照 ADR，字典與 ER 已改成 `jsonb`。#730 的「取出 `outputs` 子樹、轉文字、比對 `"key"`」在 `jsonb` 下仍成立：`jsonb` 轉文字會正規化空白，但比對字串只含引號與 key               | 已定案（D10）：照 ADR-003 D7，字典與 ER 已改成 `jsonb`                                                                                                                                                                                                                                          |
| T2  | **延後複合 FK 的落地**：migration 依資料庫分兩條路（見「三張表在兩種資料庫都能升級也能還原」），model 設 `use_alter=True`。兩個風險：（a）`compare_metadata` 的 drift 測試在 SQLite 反射時，未必讀得出 `DEFERRABLE`，可能誤報或漏報；（b）SQLite 有資料時的 downgrade，依賴三個 `DROP` 在同一個交易裡、延後的 FK 在提交時才檢查                                                                                                                                                                           | `dba` 在兩種資料庫跑 drift 測試，並加「有資料時 downgrade 不出錯」的整合測試；SQLite 反射讀不出時，在測試寫明比對方式，不靠略過。clarification §交給後續產出 已排給 `[@dba]`                                                                                                                    |
| T3  | **`task` 後補欄位**：第一批不含 `dataset_version_id`、`current_guideline_version_id` 等八欄。SQLite 的 `ADD COLUMN` 加不了沒有預設值的 `NOT NULL` 欄位，也加不了帶 FK 的 `NOT NULL` 欄位，只能重建 `task`；而 `task_config_version`、`task_membership` 有列指向它時，重建會撞上 RESTRICT                                                                                                                                                                                                                  | 字典已寫明「後補的 `NOT NULL` 欄位要在第一筆任務寫入之前補齊」；交給建立任務（03-02）的 change（clarification §交給後續產出）。正式環境在那之前沒有任何寫入任務的路徑                                                                                                                           |
| T4  | **交易與 session**：本次全部只讀。`TaskRoleReader` 與 `task_cells` 用請求的 `AsyncSession`，不 commit；例外時由 `get_db` rollback。API 的 async session 與 worker 的同步 session 分離，本次沒有 worker 或 Celery 的讀法。`TaskRoleReader` 沒有狀態，多個請求同時用同一個實例是安全的                                                                                                                                                                                                                      | 照 [B3](../../../docs/development/rules/backend-agent-rules.mdx#b3-session-的生命週期)、[B4](../../../docs/development/rules/backend-agent-rules.mdx#b4-交易的擁有層)                                                                                                                           |
| T5  | **效能**：每個任務範圍的請求，第 2b 步一個 `SELECT`，可走 `ix_task_membership_user_status`（`user_id`、`membership_status`）再以 `task_id` 過濾；D3 的 `EXISTS` 子查詢以 `task` 的 PK 對到一列，不另加索引；`task_cells` 兩個 `SELECT`；與上限取交集在記憶體內，不多讀；列表一頁 100 列只多三次讀取。不快取，依 S3 與 ADR-004 D6 的第一版。PostgreSQL 的 FK 欄不會自動建索引，`task.created_by_user_id`、`archived_by_user_id` 沒有索引；但帳號刪除是就地匿名化、不刪 `users` 列，RESTRICT 的檢查不會發生 | 不預先優化；出現實際瓶頸再另開 issue                                                                                                                                                                                                                                                            |
| T6  | **批次的 `IN` 清單大小**：`MAX_TASK_IDS` 是 100，等於列表一頁的上限（03-01 §排序與分頁 第 2 條），遠低於 SQLite 的變數上限                                                                                                                                                                                                                                                                                                                                                                                | 照 `actor_names` 的前例                                                                                                                                                                                                                                                                         |
| T7  | **沒有端點的模組**：`router.py`、`schemas.py` 只有模組說明，用來滿足分層契約（前例是 `dashboard` 的 `repository.py`）。`create_app` 不掛 router，`OPENAPI_TAGS` 不加 `task`，`backend/openapi.json` 不變。`test_layer_boundaries.py` 以萬用字元涵蓋新模組，不必改                                                                                                                                                                                                                                         | 模組掛載與 tag 由 #730 加（#730 system-design T8）                                                                                                                                                                                                                                              |
| T8  | **測試與 S10**：有了真實來源，任務範圍授權的整合測試不再用替身取代成員身分。Q1 讓三支既有測試的前提不成立，授權探測路由也要多一條讀標準答案的路由；接上 `TaskRoleReader` 之後，另有兩支既有測試要改。逐項見下方「T8：測試的改法」                                                                                                                                                                                                                                                                         | planner 依此排 tasks（`[@backend-developer]`）；測試位置依 [testing-agent-rules T1](../../../docs/development/rules/testing-agent-rules.mdx#t1-三層的範圍位置指令與生命週期)                                                                                                                    |
| T9  | **與 #730 分支的合併衝突**：#730 的 `feat/task-list` 改過同一批常駐文件段落，包括字典 §五 三張表與 2026-12-09 的決策紀錄、ER 的 note、`backend-modules.mdx` 的 §task 與 §預定模組與資料表歸屬                                                                                                                                                                                                                                                                                                             | #730 依 #730 D27 接續時，先以本單合併後的 `main` 為準（clarification §交給後續產出）：三張表的部分不再改，只留「標記階段由 `status` 推出」；§task 把列表與刪除的內容併進本單建立的那一節；介面名稱改用本文的 `TaskRoleReader.active_roles_by_task`、`Authorizer.task_cells`、`TaskCells.allows` |
| T10 | **路線圖同步**（issue 驗收條件第 6 條）不是 `sd` 的產出                                                                                                                                                                                                                                                                                                                                                                                                                                                   | planner 在 tasks 排一個 `[@technical-writer]` 工作，同步 `docs/product/roadmap.mdx` 的 §排序依據 與決策紀錄                                                                                                                                                                                     |
| T11 | **上限與固定格是兩份資料**：06-02 規格 PR 合併、#1022 落地之後，任務層上限外的 23 格同時是固定關（`fixed`）與上限外（`ceiling`），兩份不一致時角色設定與判定會各說各話。另外，#1022 之前角色設定頁打得開這些格；06-02 改成固定格之後，已存成開的格會讓讀整份矩陣回 `409 ADMIN_ROLE_MATRIX_STORED_INVALID`                                                                                                                                                                                                 | 交集保留作縱深防禦（clarification §交給後續產出）。本單以單元測試守「初始值都在上限內」「平台層上限外的格都是固定關」；#1022 加「任務層固定關的格等於上限外的格」的測試，並附把已存成開的上限外格改回關的資料修正（`backend-modules.mdx` §已知限制）                                            |

### T8：測試的改法

**Q1 之下會失敗的三支既有測試**。三支都先把標記員 × `task.detail.view` 改成開，再期待標記員通過第 3 步；在 Q1 之下那一格在上限外，標記員在第 3 步就回 `403`。改法都是讓標記員改用他在上限內的 `annotation.annotate`，不再改矩陣：

| 測試                                                                     | 位置                                       | 在 Q1 之下怎麼失敗                                                                                                                                                                                                              | 改法                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| :----------------------------------------------------------------------- | :----------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `test_ground_truth_is_closed_to_every_role`                              | `tests/integration/test_authz_task.py`     | 先以 `matrix_db` 把資料庫的標記員 × `task.detail.view` 改成開，四位呼叫者各自 `_assert_granted(task_path("task.detail.view"))`，再讀 `answer_path`。標記員那一次在第 3 步回 `403`，`_assert_granted` 失敗                       | 拿掉改矩陣的那段與 `matrix_db`，矩陣維持初始。兼專案負責人的系統管理員、專案負責人與審核員照舊走 `task_path("task.detail.view")` 與 `answer_path`；標記員改走 `task_path("annotation.annotate")` 與新的 `annotate_answer_path`。四次都斷言 `404 NOT_FOUND`、`message` 與不存在的資源相同、`data` 為 `null`、序列化後不含 `answer`、`groundTruth`、`isTestItem` 與任務識別碼。成員資格改由 `tests/factories/tasks.py` 寫進資料庫，不用 `FakeTaskMembershipReader` |
| `test_the_barrier_refuses_every_role_after_the_cell_has_passed`          | `tests/unit/test_authorizer_conditions.py` | 參數化四組 `(system_role, task_role)`，先 `matrix.set("task", "annotator", "task.detail.view", True)`，再斷言 `authorize(TASK_DETAIL_VIEW)` 通過。`("user", "annotator")` 那一組的第一次 `authorize` 丟 `PermissionDeniedError` | 參數多一個權限鍵：前三組用 `TASK_DETAIL_VIEW`，標記員那一組用 `ANNOTATION_ANNOTATE`；拿掉 `matrix.set(...)`。其餘斷言不變：`grant.effective_roles` 是那一個角色、屏障只被呼叫一次、`NotFoundError` 的 `params` 為空                                                                                                                                                                                                                                              |
| `test_an_annotator_reading_ground_truth_gets_a_plain_not_found_envelope` | `tests/unit/test_authorizer_conditions.py` | 先把標記員 × `task.detail.view` 改成開，自建的路由掛 `require_permission(K.TASK_DETAIL_VIEW, task_id_param="taskId", conditions=(GroundTruthBarrier(),))`。在 Q1 之下回 `403 PERMISSION_DENIED`，`status_code == 404` 失敗      | 路由改掛 `K.ANNOTATION_ANNOTATE`，拿掉 `matrix.set(...)`；其餘斷言不變：`404`、`code` 為 `NOT_FOUND`、`data` 為 `null`、`message` 與找不到路由相同、序列化後不含答案字樣與任務識別碼                                                                                                                                                                                                                                                                             |

**授權探測路由**（`backend/tests/authz_probe.py`）：

- 加 `ANNOTATE_ANSWER_PATH`（`PREFIX + "/tasks/{taskId}/annotate-ground-truth"`）與 `annotate_answer_path(task_id)`，由 `add_authz_probes` 以 `_add_task_probe(router, ANNOTATE_ANSWER_PATH, PermissionKey.ANNOTATION_ANNOTATE, conditions=[GroundTruthBarrier()])` 加上，兩者列進 `__all__`；模組 docstring 改成兩條讀標準答案的路由。
- 原本 `task.detail.view` 那條保留：專案負責人與審核員用它；`test_an_annotator_whose_cell_is_off_is_refused_before_ground_truth` 也用它，標記員在第 3 步回 `403`，結果不變。
- 路由直接加進 `probe_router`，`test_harness_parity.py` 看得到，不必改；正式的 `create_app` 不掛，`openapi.json` 不變。

**接上 `TaskRoleReader` 之後要改的既有測試**：

- `test_a_task_scoped_operation_without_a_reader_is_an_internal_error`（`tests/integration/test_authz_task.py`）：`create_app` 已放進 `TaskRoleReader`，這支要先從 `app.state` 拿掉 `task_membership_reader`，才驗得到接線錯誤回 `500 INTERNAL_ERROR`。
- `test_main.py`：原本斷言 `app.state` 沒有 `task_membership_reader`，改成斷言它是 `TaskRoleReader`。
- `test_authz_task.py` 其餘任務範圍的案例：`reader` fixture 與 `FakeTaskMembershipReader` 換成 `tests/factories/tasks.py` 寫進資料庫的任務與成員資格，兩種資料庫都跑，斷言不變（S10）。

**新增的測試**：

- `tests/integration/test_authz_task.py`（兩種資料庫）：涵蓋生效、停用、邀請中、已移除（D1）、從未是成員、沒有任務角色的系統管理員、換成另一個任務、已封存任務的成員（D3）、聯集、作用角色。「格被關掉、認不得與待啟用的鍵」是這支檔既有的測試，維持原位；缺列、版本列不在等新案例放在 `test_authz_task_matrix.py`（design 決策 8）。
- `tests/integration/test_authz_task_matrix.py`（兩種資料庫）：任務層格缺列、矩陣版本列不在，以及任務範圍第 3 步在真實矩陣上的其他案例（design 決策 8）。
- `tests/integration/test_authz_task_ceiling.py`（兩種資料庫）：「存檔被改壞時授權仍把上限外的格當關」：以 `matrix_db` 把標記員 × `task.detail.view` 改成開，標記員走 `task_path("task.detail.view")` 與 `answer_path` 都回 `403`，屏障沒有執行，回應不含答案。
- `tests/unit/`：`_cells_pass` 與 `TaskCells.allows` 的純規則，以 `FakePermissionMatrixProvider` 測。涵蓋上限外的格存成開仍為否、聯集裡有一格在上限內為開就通過。平台層在替身裡把平台成員 × 系統管理類的格設成開，第 3 步與 `allows_system_role` 仍當關。
- `tests/unit/` 的登錄表不變式：`ceiling` 的角色集合等於 `initial` 的角色集合；初始值為開的格都在上限內；平台層上限外的格恰好是固定關的格；任務層上限外恰好是 §權限檢查點 的 23 格。
- `tests/integration/task/`（兩種資料庫）：`TaskRoleReader` 的批次、上限 100、空集合、「一頁 100 個只有一次查詢」，以及已移除與已封存讀不到角色；部分唯一索引允許「一列 `removed` 加一列未移除」，擋下第二列未移除的。
- `test_check_constraints_match_migrations.py` 加三個由程式推出的 CHECK：`task_role`、`status`，以及 `membership_status` 的四個值。
- `test_db_comments.py` 的 `LANDED_TABLES` 與 `database-migration` 的底線到 17 張（D12）。
- `critical-coverage.json` 的「授權與權限檢查」加 `task/service/memberships.py` 與 `task/repository.py`（D11），由 planner 排進 tasks。

## system-analysis 待決問題的定案

sa 的 10 條待決已在 clarification（8e29e4c5）定案：Q1、Q2 由維護者 2026-12-10 以問答回覆；D1–D9 由主 session 依維護者授權裁定，採用本文原本的技術提案。維護者推翻任何一項時，依新答案回修本文。

| sa 待決              | 定案                                                                                                                                                                                                                                                               | 本設計怎麼落地                                                                                                                                                                                                                                                                                                                                                                          |
| :------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 上限外的格         | Q1：判定套用 PRD 上限，上限外的格一律當關（讀法 B）；另由 06-02 的規格 PR 把這些格改成固定關（讀法 C，06-02 Q40），角色設定的實作在 #1022。Q2：專案負責人 ×「以審核員身分審核」屬上限內（06-02 Q41）。06-02 Q40 另確認審核員 ×「處置最終例外」「裁定爭議」屬上限外 | `PermissionSpec.ceiling`（逐格見 §權限檢查點）與共用的 `_cells_pass`，第 3 步、`allows_system_role`、`TaskCells.allows` 都取交集。新 Scenario「存檔被改壞時授權仍把上限外的格當關」；既有 Scenario「標準答案不經任何角色放行」的前提調整，三支既有測試與探測路由的改法見 T8；`error-codes.mdx` 與 `endpoint-authorization.mdx` 已改（47371747）。06-02 與 #1022 落地後交集仍保留（T11） |
| 2 移除               | D1：保留那一列、標 `removed`，唯一限制改成只算未移除列的部分唯一索引                                                                                                                                                                                               | `membership_status` 的 CHECK 多一個值、唯一限制換成 `ix_task_membership_task_user_role_not_removed`，字典與 ER 已改（47371747）；新 Scenario「已移除的成員資格不擋同一個角色再加入」。讀取端仍只認 `active`，判定結果不變                                                                                                                                                               |
| 3 尚無帳號的邀請     | D2：照字典，`user_id` 必填；以 Email 邀請還沒有帳號的人由 #766 處理，需要時另建邀請表                                                                                                                                                                              | 沒有欄位異動；字典 §待決 第 4 列改寫（47371747）。提醒 #766：若改成「同一張表、`user_id` 可空」，SQLite 要重建 `task_membership`，那時已有別的表以 RESTRICT 指向它並且有列，重建會失敗；另建邀請表可以避開                                                                                                                                                                              |
| 4 封存               | D3：共用判定處理，`active_membership` 加「任務未封存」，授權、回報、列表一起適用                                                                                                                                                                                   | `EXISTS` 子查詢；`test_authz_task.py` 加「已封存」的案例；`error-codes.mdx` 的 `NOT_FOUND` 已補（47371747）。代價是之後的復原封存要走平台層的授權，不能用任務範圍的授權                                                                                                                                                                                                                 |
| 5 回報讀取失敗       | D4：比照平台層，讀取失敗整個請求失敗，不回報為否                                                                                                                                                                                                                   | `task_cells` 與 `TaskRoleReader` 不接住例外，見「讀不到成員身分或矩陣時請求失敗而不是回報為否」                                                                                                                                                                                                                                                                                         |
| 6 核心與實作的位置   | D5：照 ADR-004 D6，判定與讀取介面在 `app/core/`，讀取的實作在 `task` 模組，由 `app/main.py` 組裝；issue 驗收條件第 2 條已改字                                                                                                                                      | 本設計照此。tasks 的群組依此分：`dba` 寫三張表與 migration；`backend-developer` 寫 `task` 模組、`core` 與組裝                                                                                                                                                                                                                                                                           |
| 7 03-03 的兩種角色   | D6：本單不改規格，交 #766 用 spec-writing 修正，以 PRD 的三種為準                                                                                                                                                                                                  | 無：`task_role` 的 CHECK 收三種，值等於 `core.permissions.TASK_ROLES`                                                                                                                                                                                                                                                                                                                   |
| 8 業務流程           | D7：不在本單，比照 #755 的結論                                                                                                                                                                                                                                     | 無；只影響 specs 的追溯寫法                                                                                                                                                                                                                                                                                                                                                             |
| 9 成員生命週期的缺口 | D8：交 #766                                                                                                                                                                                                                                                        | 無：讀取每次從資料庫讀、只認 `active` 與任務未封存，任何起始狀態與轉換都不必改本設計                                                                                                                                                                                                                                                                                                    |
| 10 兩種結果或三種    | D9：維持兩種（`404`、`403`），03-03 的三種畫面由 #763 依情境對應                                                                                                                                                                                                   | 無：`authorize` 不多回第三種原因，呼叫端因此分不出「有沒有成員身分」「任務存不存在」（S3「被隱藏的任務不洩漏它存在」）                                                                                                                                                                                                                                                                  |

sd 與 planner 自己列的技術待決，也在同一份 clarification 定案：

- D10（即 T1）：`config_payload` 照 ADR-003 D7 用 JSONB。
- D11：`critical-coverage.json` 的「授權與權限檢查」加 `task/service/memberships.py` 與 `task/repository.py`（T8）。
- D12：`database-migration` 的載入底線與 `LANDED_TABLES` 到 17 張（§資料模型異動、T8）。
