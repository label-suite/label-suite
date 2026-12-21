# System Design

本次的後端工作只有一件事：**把審核員的「看任務統計」「看品質分析」「看資料匯入與版本」三格移出 PRD 上限、初始值改為關**（規格 06-02 §固定格不能改 第 6 條、§預設矩陣 第 2、7 條、Q43；PRD §權限矩陣「05 資料集分析」「05 資料匯入與版本」審核員為 `—`）。上限外的任務層格由 23 格變成 26 格。

側欄停用、儀表板卡 B／卡 C 改成說明卡、被擋下的落點與說明都是前端工作：它們需要的資料（本人有沒有任務角色、有沒有專案負責人）已由 #766 交付的 `getTaskRoleSummary`（`held_roles`）提供，儀表板入口格由 `getDashboardEntryAccess` 提供，**兩者都不改**（見 §技術待決與取捨 T3、T4）。本次**沒有新端點、沒有改端點的請求或回應形狀**，所以 api-contract 只需寫「無端點異動」並列出行為變化（審核員資料集三格的 `fixed` 由假變真、初始值由開變關）。

設計的主軸與 #1022 相同：**上限只寫在 `app/core/permissions.py` 的登錄表，固定格由 `ceiling` 推出，其他元件都不必改**。角色設定的儲存檢查、已儲存矩陣的可信判斷、回應的 `fixed` 與矩陣提供者的 WARNING 都只讀 `PermissionSpec.fixed`；授權第 3 步本來就把矩陣存的值與 `ceiling` 取交集，所以審核員不論存的值為何都讀不到資料集分析。另加一個資料修正 revision，把已存成開的三格改成關，否則 06-02-S80 會讓既有矩陣整份載入失敗。

目錄分層照定案 `app/modules/<module>/`，成功回應包一層 envelope，前綴 `/api/v1`。

## 元件清單

| 層                | 元件                                                       | 位置                                                                                                                                                                                                                                                                    | 本次     | 職責與異動                                                                                                                                                                                                                                                                                                                            |
| :---------------- | :--------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 共用（core）      | `PermissionSpec`、`_task`、`_SPECS`、`PERMISSION_REGISTRY` | `backend/app/core/permissions.py`                                                                                                                                                                                                                                       | **修改** | 三個鍵的 `_task(...)` 項目改兩處：`ceiling=_inside(True, False, False)`（審核員由上限內改為上限外）、`initial` 的審核員值改為 `False`（`dataset.stats.view`、`dataset.quality.view`、`dataset.ingestion.view`）。`_task` 由 `ceiling` 推出 `fixed`，所以這三格自動成為固定關。簽章不變。模組 docstring 的「23 格」改 26、初始值段改寫 |
| 共用（core）      | `Authorizer`、`_cells_pass`、`TaskCells`                   | `backend/app/core/authz.py`                                                                                                                                                                                                                                             | 沿用     | 交集照舊，審核員三格不論存的值都是關；不改（規格 06-02 §授權判斷的順序 第 3 條）                                                                                                                                                                                                                                                      |
| Router            | `AdminRouter`（`getRoleMatrix`、`updateRoleMatrix`）       | `backend/app/modules/admin/router.py`                                                                                                                                                                                                                                   | 沿用     | 不改                                                                                                                                                                                                                                                                                                                                  |
| Service           | `RoleSettingsService`                                      | `backend/app/modules/admin/service/role_settings.py`                                                                                                                                                                                                                    | 沿用     | `_matrix_data` 的 `fixed=role in spec.fixed` 對三格自動為真；儲存送成開走 `fixed_cell`                                                                                                                                                                                                                                                |
| Service（純函式） | `check_submission`、`check_stored`、`_reason`              | `backend/app/modules/admin/service/matrix_rules.py`                                                                                                                                                                                                                     | 沿用     | 都讀 `spec.fixed`；不改程式，docstring 若寫「23」則同步                                                                                                                                                                                                                                                                               |
| Service           | `AdminPermissionMatrixProvider`                            | `backend/app/modules/admin/service/matrix_provider.py`                                                                                                                                                                                                                  | 沿用     | 讀到三格存成開會記 `roleMatrix=fixed_cell_invalid`（只記鍵與角色），回傳值不變                                                                                                                                                                                                                                                        |
| Repository        | `AdminRolePermissionRepository`                            | `backend/app/modules/admin/repository.py`                                                                                                                                                                                                                               | 沿用     | 不改                                                                                                                                                                                                                                                                                                                                  |
| Model             | `AdminRolePermission`、`AdminRolePermissionVersion`        | `backend/app/modules/admin/models.py`                                                                                                                                                                                                                                   | 沿用     | `ck_admin_role_permission_fixed_cells` 只收平台層固定格，任務層不受影響，不改                                                                                                                                                                                                                                                         |
| Migration         | 資料修正 revision `reset_reviewer_dataset_cells`           | `backend/alembic/versions/<日期>_<rev>_reset_reviewer_dataset_cells.py`                                                                                                                                                                                                 | **新增** | 接在目前的 head `4ae0a68be1b3` 之後（apply 開工時再確認 head）；自帶三格的字面清單，不 import 應用程式；見 §資料模型異動                                                                                                                                                                                                              |
| Service           | `TaskRoleSummaryService`、`getTaskRoleSummary`             | `backend/app/modules/task/service/role_summary.py`、`router/self_service.py`                                                                                                                                                                                            | 沿用     | 側欄的任務角色來源，只回本人生效中的角色名稱；不改（待決 T3、SA 待決 4）                                                                                                                                                                                                                                                              |
| Service           | `DashboardService.entry_access`                            | `backend/app/modules/dashboard/service.py`                                                                                                                                                                                                                              | 沿用     | 卡 A 的按鈕只需 `canViewTaskList`；不改                                                                                                                                                                                                                                                                                               |
| 既有測試          | 登錄表、遷移清單、上限的測試                               | `backend/tests/unit/test_permission_registry.py`、`test_ceiling_cells_migration_list.py`、`tests/unit/admin/test_matrix_rules_ceiling.py`、`tests/integration/admin/test_role_matrix_ceiling.py`、`test_task_fixed_cells_storage.py`、`test_admin_permission_schema.py` | **修改** | 見 §技術待決與取捨 T1、T2                                                                                                                                                                                                                                                                                                             |

**新增共用元件**：沒有（[R1](../../../docs/development/rules/agent-rules.mdx#r1-先搜尋再新增)）。搜過 `app/core/permissions.py`（`ceiling`、`fixed`、`initial`）、`matrix_rules.py`（固定格判斷都在 `_reason` 與 `check_stored`，都讀 `spec.fixed`）、`authz.py`（`_cells_pass` 取交集）、`alembic/versions/20261211_0410_62c090bfe99d_reset_task_cells_outside_ceiling.py`（資料修正的做法）與 `task/service/role_summary.py`（側欄的資料來源）。結論是登錄表是上限與固定格的唯一來源，只要改它與補一個資料修正 revision，不必另寫 helper。

**跨模組取用**：沒有。本次只動 `core`、`admin`（只有測試與 migration）；`admin` 本來就從 `app.core.permissions` 讀登錄表。不新增 `ignore_imports`、稽核寫入或權限檢查（[ADR-003 D12](../../../docs/development/adr/003-backend-architecture.mdx#d12-跨模組呼叫只走-service-對-service-的公開函式)、[D13](../../../docs/development/adr/003-backend-architecture.mdx#d13-稽核紀錄的-model-與寫入函式放在-core)、[ADR-004 D6](../../../docs/development/adr/004-auth-and-security.mdx#d6-權限矩陣當授權輸入)）。

## 分層與類別

職責分層不變；下圖只畫這次修改或直接受影響的類別。Model 只畫屬性，表間關聯以 ER 為準。

```mermaid
classDiagram
  direction LR
  class PermissionSpec {
    <<core 修改>>
    +key PermissionKey
    +layer PermissionLayer
    +section PermissionSection
    +enabled bool
    +initial Mapping~str, bool~
    +fixed Mapping~str, bool~
    +ceiling Mapping~str, bool~
  }
  class PERMISSION_REGISTRY {
    <<core 修改>>
    dataset.stats.view reviewer 上限外、初始關
    dataset.quality.view reviewer 上限外、初始關
    dataset.ingestion.view reviewer 上限外、初始關
  }
  class Authorizer {
    <<core 沿用>>
    +authorize(principal Principal, key PermissionKey, db AsyncSession) AccessGrant
    +task_cells(key PermissionKey, db AsyncSession) TaskCells
  }
  class RoleSettingsService {
    <<service 沿用>>
    +get_matrix() RoleMatrixData
    +save_matrix(principal Principal, request RoleMatrixUpdateRequest) RoleMatrixUpdateData
  }
  class matrix_rules {
    <<service 純函式 沿用>>
    +check_submission(cells Iterable~SubmittedCell~) SubmissionCheck
    +check_stored(rows Iterable~StoredCell~) StoredCheck
  }
  class AdminPermissionMatrixProvider {
    <<service 沿用>>
    +lookup(db AsyncSession, layer PermissionLayer, key PermissionKey, role_keys frozenset~str~) MatrixLookup
  }
  class AdminRolePermission {
    <<model 沿用>>
    +role_type str
    +role_key str
    +permission_key str
    +allowed bool
    +updated_at datetime
  }
  class AdminRolePermissionVersion {
    <<model 沿用>>
    +id int
    +version int
    +updated_at datetime
  }
  class reset_reviewer_dataset_cells {
    <<migration 新增>>
    +REVIEWER_DATASET_CELLS tuple
    +upgrade() None
    +downgrade() None
  }
  PERMISSION_REGISTRY o-- PermissionSpec
  RoleSettingsService ..> matrix_rules
  RoleSettingsService ..> PERMISSION_REGISTRY
  matrix_rules ..> PERMISSION_REGISTRY
  AdminPermissionMatrixProvider ..> PERMISSION_REGISTRY
  Authorizer ..> PERMISSION_REGISTRY : ceiling 取交集
  reset_reviewer_dataset_cells ..> AdminRolePermission : sa.table 字面
  reset_reviewer_dataset_cells ..> AdminRolePermissionVersion : sa.table 字面
```

## 關鍵情境

標題用規格書驗收標準的名稱。07-01、02-01、04-01 的條目（側欄停用、被擋下、說明卡）全在前端，只有 07-01-S95、S96、S97 以後依賴的資料來源與本次後端有交界，列在最後一張。

### Scenario: 審核員的資料集三格固定關閉（06-02-S85）

```mermaid
sequenceDiagram
  participant Client
  participant Auth as get_current_principal
  participant Perm as require_permission(admin.role_settings.view)
  participant Router as AdminRouter
  participant Service as RoleSettingsService
  participant Repository as AdminRolePermissionRepository
  participant DB
  Client->>Auth: GET /api/v1/role-matrix（cookie）
  alt 沒有有效登入狀態
    Auth-->>Client: 401
  else 登入有效
    Auth->>Perm: Principal
    alt 不是系統管理員（矩陣格為關）
      Perm-->>Client: 403 PERMISSION_DENIED
    else 通過
      Perm-->>Router: AccessGrant
      Router->>Service: get_matrix()
      Service->>Repository: 讀整份矩陣與版本
      Repository->>DB: SELECT
      Service->>Service: check_stored(rows)
      alt 已存的固定格有任何一格不是固定值（含審核員三格存成開）
        Service-->>Client: 整份不可信，錯誤見 06-02-S80
      else 可信
        Service->>Service: fixed = role in PermissionSpec.fixed（審核員三格為真）
        Service-->>Router: RoleMatrixData（三格 fixed=true、allowed=false）
        Router-->>Client: 200 envelope
      end
    end
  end
```

### Scenario: 上限外的格送成開被拒絕（06-02-S79）

審核員的資料集三格也走同一條規則：送成開回 `400 ADMIN_ROLE_MATRIX_INVALID`（`fixed_cell`），已儲存的矩陣不動。

```mermaid
sequenceDiagram
  participant Client
  participant Auth as get_current_principal
  participant Perm as require_permission(admin.role_settings.manage)
  participant Router as AdminRouter
  participant Service as RoleSettingsService
  participant Rules as matrix_rules
  Client->>Router: PUT /api/v1/role-matrix（審核員的 dataset.stats.view 設成開）
  Router->>Auth: 驗證登入與 CSRF
  alt 沒有有效登入狀態
    Auth-->>Client: 401
  else 登入有效
    Auth->>Perm: Principal
    alt 不是系統管理員
      Perm-->>Client: 403 PERMISSION_DENIED
    else 通過
      Router->>Service: save_matrix(principal, request)
      Service->>Rules: check_submission(cells)
      Rules-->>Service: invalid 含 reviewer × dataset.stats.view（fixed_cell）
      Note over Service: 不開交易、不寫格、不升版本、不寫稽核
      Service-->>Client: 400 ADMIN_ROLE_MATRIX_INVALID（errors 逐格，訊息不含值）
    end
  end
```

### Scenario: 存檔裡上限外的格被打開也整份拒絕載入（06-02-S80）

三格存成開的既有資料在遷移後不再出現；沒有跑遷移、直接改資料庫造成的存成開，載入時照舊整份拒絕。

```mermaid
sequenceDiagram
  participant Client
  participant Router as AdminRouter
  participant Service as RoleSettingsService
  participant Repository as AdminRolePermissionRepository
  participant DB
  Client->>Router: GET /api/v1/role-matrix
  Router->>Service: get_matrix()
  Service->>Repository: 讀整份矩陣與版本
  Repository->>DB: SELECT
  Service->>Service: check_stored(rows)
  alt reviewer × dataset.* 存成開
    Service-->>Client: 5xx 矩陣不可信（既有錯誤碼，不回值）
  else 全部合法
    Service-->>Client: 200 envelope
  end
```

### Scenario: 預設矩陣的任務層初始值（06-02-S33）

初始值只有兩處用到登錄表：升版寫入的種子（既有 revision `4180e5b4471c`，不改）與「與登錄表比對」的整合測試。新增的資料修正 revision 讓種子在升到 head 後與登錄表一致。

```mermaid
sequenceDiagram
  participant Alembic
  participant Seed as revision 4180e5b4471c
  participant Fix as reset_reviewer_dataset_cells
  participant DB
  participant Test as 整合測試（parity）
  Alembic->>Seed: upgrade（寫 62 格初始值，審核員三格為開）
  Seed->>DB: INSERT
  Alembic->>Fix: upgrade
  Fix->>DB: UPDATE 三格 allowed=false WHERE allowed
  Fix->>DB: 有改到才 UPDATE version = version + 1
  Test->>DB: 讀 head 的矩陣
  Test->>Test: 與 applicable_cells() 逐格相同
```

### Scenario: 不是專案負責人時資料集分析顯示但停用（07-01-S96）

後端沒有新工作；前端以既有的 `getTaskRoleSummary` 判斷，下圖只標出資料來源的邊界。

```mermaid
sequenceDiagram
  participant Client
  participant Auth as get_current_principal
  participant Router as TaskSelfServiceRouter
  participant Service as TaskRoleSummaryService
  participant Repository as TaskMembershipRepository
  participant DB
  Client->>Auth: GET /api/v1/task-role-summary（cookie）
  alt 沒有有效登入狀態
    Auth-->>Client: 401
  else 登入有效
    Auth->>Router: Principal
    Router->>Service: summarize(principal)
    Service->>Repository: held_roles(principal.user_id)
    Repository->>DB: 生效中的成員身分（未封存任務、啟用中）
    Service-->>Router: held_roles（只有角色名稱，沒有任務）
    Router-->>Client: 200 envelope
    Note over Client: held_roles 不含 project_leader → 前端把資料集分析顯示為停用
  end
```

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`

| 節                 | 異動     | 摘要                                                                           |
| :----------------- | :------- | :----------------------------------------------------------------------------- |
| §admin（固定格段） | 修改     | 上限外的任務層格 23 → 26，列出審核員資料集三格；資料修正 revision 由一個變兩個 |
| 決策紀錄           | 新增一列 | 審核員三格移出上限（規劃，待實作後依程式校正）                                 |

`§`core/` 各模組` 的 `permissions.py` 列沒有寫格數，不改；`§dashboard`、`§task` 不改。

## 資料模型異動

- 字典：`docs/diagrams/architecture/data-table-dictionary.mdx`
- ER：`docs/diagrams/architecture/database-schema.er.json`

字典與 ER 已同步並通過 `pnpm check:er`。

| 表                              | 異動                     | 欄位／索引                                                                                                                                                                                                                                                 | 波及的表（依字典 FK 與被參照） | Alembic migration 可逆                                                                                               | SQLite 與 PostgreSQL 的差異                                                                                                                                              |
| :------------------------------ | :----------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------- | :------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `admin_role_permission`         | 資料修正，無 schema 變更 | 無新增或變更的欄位與索引；`allowed` 說明改「26 個固定格」；把 `role_type='task'`、`role_key='reviewer'`、`permission_key` 為 `dataset.stats.view`／`dataset.quality.view`／`dataset.ingestion.view` 且 `allowed` 為真的列改成假，`updated_at` 設為升版時間 | 無（表沒有 FK、沒有被參照）    | `downgrade` 為空操作，不還原（存成開的值沒有保存；還原只會重建一份被角色設定拒絕載入的矩陣）。步驟本身成功，不擋降版 | 無差異：只用 `sa.table()`、綁定參數與 `IS TRUE` 條件的 UPDATE，沒有 JSON、批次模式或日期函式；布林在 SQLite 是 0／1，由 SQLAlchemy 轉換；整個步驟在 Alembic 的升版交易內 |
| `admin_role_permission_version` | 資料修正                 | 有改到格才 `version = version + 1`、`updated_at` 設為升版時間；一格都沒改到不動；版本列不在時不建立                                                                                                                                                        | 無                             | 同上，不還原                                                                                                         | 同上；`version + 1` 在單一 UPDATE 內計算，兩種資料庫都安全                                                                                                               |

遷移的細節：

- 清單是字面常數 `REVIEWER_DATASET_CELLS`（三組 `(role_key, permission_key)`），不從登錄表讀，已部署的 revision 不跟著日後改動。不修改 `62c090bfe99d`（已部署的 migration 不再修改）。
- 缺列不補、其他損壞不碰（未知鍵、錯層、平台固定格被改）仍留給載入時拒絕。
- 不寫稽核事件（部署步驟，不是管理員的操作；與 `62c090bfe99d` 一致，見待決 T2 對 SA 待決 6 的建議）。
- 記一行 `roleMatrix=reviewer_dataset_cells_reset cells=<n>`。
- 新增 revision 為 head 之後，**全新資料庫**升到 head 時，種子寫入的審核員三格為開，這個 revision 會把它們改成關並把版本由 1 加到 2。見 T1。

## 給使用者的介面說明

本次修改 `backend/app/core/permissions.py`（共用元件）。它沒有新增函式或型別，只改登錄表的三筆資料；以下依範本逐項說明，沒有變動之處寫「不變」。

- **例外歸屬**：登錄表本身不丟例外。下游沿用的例外分類不變：儲存送成開（`fixed_cell`）是使用者可修正的拒絕（`400 ADMIN_ROLE_MATRIX_INVALID`）；載入時發現存成開是資料損壞，整份拒絕（伺服器側故障，非使用者可修正）；矩陣提供者讀取失敗的資料庫例外原樣往上傳。呼叫端傳入的 callback 或驗證器：沒有。
- **同步或非同步**：登錄表是模組載入時建好的唯讀常數（`MappingProxyType`），讀取是同步、不阻塞；用到它的授權與角色設定仍是 async，資料庫讀取由呼叫端的 session 負責。
- **失敗後誰重試或清理**：沒有寫入。資料修正 revision 在 Alembic 升版交易內，失敗整個回復，由部署的人修正後重跑；`downgrade` 不還原。
- **生命週期與可跨越的執行邊界**：登錄表隨行程啟動建立、唯讀、不可在執行期改變（既有測試保證）；API 行程與 worker 各自 import 同一份。矩陣的值不快取，每次授權重讀（ADR-004 D6）。
- **下一個已知呼叫者**：05 資料集分析各子單（E6 #717）會掛 `dataset.stats.view` 等鍵的 `require_permission`；審核員因 `ceiling` 為假而在第 3 步被拒（403），專案負責人不受影響。05 的實作不需自己擋審核員，也不得讀 `ceiling` 以外的來源判斷。

## 權限檢查點

| 層                                 | 檢查                                           | 角色與格                                                                                                                                                                       |
| :--------------------------------- | :--------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 授權第 3 步（`app/core/authz.py`） | 矩陣存的值與 `PermissionSpec.ceiling` 取交集   | 審核員的 `dataset.stats.view`、`dataset.quality.view`、`dataset.ingestion.view` 不論存的值一律為關；專案負責人的三格與審核員其餘格不變；沒有任何一格放寬，上限依 PRD §權限矩陣 |
| 角色設定（`admin`）                | 儲存拒絕送成開、載入拒絕存成開                 | 只有系統管理員讀寫矩陣（`admin.role_settings.view`／`manage`，平台層固定格）                                                                                                   |
| 側欄與儀表板                       | 顯示與停用只依 `held_roles`、`canViewTaskList` | 只是顯示；授權不看它。就算前端把導覽項顯示成可點，被點進的後端端點仍各自走四段授權                                                                                             |

- **欄位遮蔽**：沒有新增或變更任何回應欄位；`getRoleMatrix` 的 `fixed`、`allowed` 對三格的值改變，不屬遮蔽。
- **測試集答案隔離**：本次不新增任何標記員能到達的端點，也不改既有端點的回應；`getTaskRoleSummary` 只回本人角色名稱，不含任務識別碼、答案或測試集辨識資訊，沿用 #766。審核員資料集三格收窄只減少可達的資料，沒有放寬任何路徑。

## 技術待決與取捨

承接 system-analysis 的待決問題：**不在這裡決定**，下表只寫設計對它們如何保持可決；新的技術疑問另列 T 項。

| #                        | 問題／取捨                                                                                                                 | 設計怎麼因應                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| :----------------------- | :------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 承 SA 待決 1、2、3、5、8 | 04-01、05-01 頁面不存在、S103、「下一次操作」、說明卡的無障礙                                                              | 全是前端範圍，後端不因任何答案而變；後端不需提前準備端點                                                                                                                                                                                                                                                                                                                                                                                       |
| 承 SA 待決 4             | 「任一任務有角色」是否排除封存、已完成、停用、邀請未接受                                                                   | 後端目前的 `held_roles` 規則：只算啟用中、未封存的任務，已完成算。若答案要改，只改 `TaskMembershipRepository.held_roles` 的條件與 `getTaskRoleSummary` 的測試，不影響本次的矩陣與遷移；api-contract 把現況寫成契約，答案不同再回頭改                                                                                                                                                                                                           |
| 承 SA 待決 6             | 遷移是否記操作紀錄、版本是否前進、進行中的編輯草稿怎麼辦                                                                   | 設計暫採與 `62c090bfe99d` 相同的做法（不寫稽核、有改到才升版），這是**推測的預設**，等 clarification 決定；改成寫稽核只需在 revision 加寫入，改成不升版只需拿掉那段，都不影響其餘設計。進行中的編輯：升版讓持舊版本的人儲存時得到版本衝突，且舊畫面若把審核員三格送成開，仍會因 `fixed_cell` 被拒，兩種情形都不會寫入壞資料                                                                                                                    |
| 承 SA 待決 7             | 現有的資料集端點是否要同步收窄                                                                                             | 已搜過 `backend/app/modules/`：只有 `account`、`admin`、`dashboard`、`health`、`task`，**沒有任何資料集分析、匯入與版本的端點**，也沒有掛 `dataset.*` 鍵的 `require_permission`。所以本次只改登錄表與遷移，沒有端點要收窄；審核員的「呼叫會得到 403」測試只能在授權層面以探測路由（`authz` 現有的測試用路由）或 `Authorizer` 單元／整合測試驗，不能以真實端點驗。這點寫進 tasks                                                                |
| T1                       | 新增 revision 後，全新資料庫的矩陣版本是 2、不是 1：`test_head_has_both_matrix_tables_with_62_cells_and_version_1` 會失敗  | 選項 A：維持「有改到才升版」，測試改為預期 2 並註明原因（建議：與 `62c090bfe99d` 一致，也不需要在遷移裡判斷「是不是全新資料庫」）。選項 B：只在版本大於 1 時升版（版本 1 代表從未儲存，沒有人持有舊版本），全新資料庫維持 1，但多一個判斷分支與一種沒有被先前遷移驗證過的行為。待 planner 在 design.md 擇一；與 SA 待決 6 一併問維護者                                                                                                         |
| T2                       | 既有測試與「23」的耦合                                                                                                     | `test_ceiling_cells_migration_list.py` 目前要求 `62c090bfe99d` 的清單等於登錄表全部上限外格；改為「`62c090bfe99d` 的 23 格聯集新 revision 的 3 格，等於登錄表的 26 格」，且兩份清單互不重疊、各自筆數固定。`test_permission_registry.py` 的 23、`test_matrix_rules_ceiling.py`、`test_role_matrix_ceiling.py`、`test_task_fixed_cells_storage.py` 內與 23 或審核員三格初始值有關的斷言一併改 26 與關。這是已存在的測試必須跟著改，不是新增範圍 |
| T3                       | 側欄需要「在任一任務是專案負責人」，`held_roles` 已含 `project_leader`                                                     | 不新增端點或欄位（R1：沒有缺口）。若待決 4 的答案要求區分「已完成任務」與「進行中」，才需要擴充摘要；現在不預留                                                                                                                                                                                                                                                                                                                                |
| T4                       | 儀表板卡 A 的按鈕只需 `canViewTaskList`，卡 B、卡 C 不再有按鈕                                                             | `getDashboardEntryAccess` 的 `canCreateTask` 是否仍被前端使用，屬前端；後端欄位不刪（刪欄位是 BREAKING，且不在本次範圍）。若前端不再讀它，是否移除另開議題                                                                                                                                                                                                                                                                                     |
| T5                       | 效能與並發                                                                                                                 | 無新查詢；遷移是 3 個 UPDATE 加最多 1 個版本 UPDATE，一次性；與管理員同時儲存矩陣時，遷移在 Alembic 的升版交易內，儲存端以樂觀鎖偵測版本變動                                                                                                                                                                                                                                                                                                   |
| T6                       | session 生命週期                                                                                                           | 無新增：API 的 async session 與 worker 的 sync session 都不碰這次的程式；遷移用 Alembic 的同步連線                                                                                                                                                                                                                                                                                                                                             |
| T7                       | 契約層：`getTaskRoleSummary` 的程式 docstring 寫「any open task」，實作與 #766 的 clarification Q10 是「未封存、已完成算」 | api-contract 以實作為準（已完成算）；docstring 措辭不同屬小瑕疵，apply 時順手改成「any task that is not archived」，不改行為。SA 待決 4 若決定已完成不算才需改行為                                                                                                                                                                                                                                                                             |
