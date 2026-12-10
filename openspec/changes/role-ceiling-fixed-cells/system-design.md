# System Design

本次讓 PRD §權限矩陣 上限外的 23 個任務層格成為固定關（規格 06-02 §固定格不能改 第 6 條；Q40、Q41），並補上 #1019 移交的三項（issue #1022 §從 #1019 移交）。授權那一端（矩陣存的值與上限取交集）已由 #1019 落地，本次不改。

設計的主軸只有一句：**任務層的固定格由 `PermissionSpec.ceiling` 推出，不另寫一份清單**。角色設定的五個拒絕條件、已儲存矩陣的可信判斷、回應的 `fixed` 與授權讀矩陣時的 WARNING 都只讀 `PermissionSpec.fixed`，登錄表一改就全部涵蓋 23 格，`admin` 模組的程式不必改。另加一個資料修正 revision 把已存成開的 23 格改成關。不加資料庫 CHECK（理由見 §技術待決與取捨 T1）。

目錄分層照定案 `app/modules/<module>/`，成功回應包一層 envelope，前綴 `/api/v1`。本次沒有新端點，也沒有改端點的請求或回應形狀。

## 元件清單

| 層                | 元件                                                 | 位置                                                                        | 本次           | 職責與異動                                                                                                                                                                                                                                                                                                                                                                                   |
| :---------------- | :--------------------------------------------------- | :-------------------------------------------------------------------------- | :------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 共用（core）      | `PermissionSpec`、`_task`、`PERMISSION_REGISTRY`     | `backend/app/core/permissions.py`                                           | **修改**       | `_task` 由 `ceiling` 推出 `fixed`：上限外的角色一律 `False`，上限內的不放進 `fixed`。`_task` 本來就沒有 `fixed` 參數，建 `PermissionSpec` 時傳的是空的 `_NONE_FIXED`（`permissions.py` 第 168 行）；本次只把那個值改成由 `ceiling` 算出，簽章不變。呼叫端只給 `ceiling`，任務層的固定格與上限因此不可能分岔。`_system` 不變（平台層的固定格仍逐鍵寫）。模組 docstring 改寫固定格與上限的關係 |
| 共用（core）      | `Authorizer`、`_cells_pass`、`TaskCells`             | `backend/app/core/authz.py`                                                 | 沿用           | 交集照舊，作縱深防禦（#1019 design 決策 2）。不改                                                                                                                                                                                                                                                                                                                                            |
| Router            | `AdminRouter`（`getRoleMatrix`、`updateRoleMatrix`） | `backend/app/modules/admin/router.py`                                       | 沿用           | 不改                                                                                                                                                                                                                                                                                                                                                                                         |
| Service           | `RoleSettingsService`                                | `backend/app/modules/admin/service/role_settings.py`                        | 沿用           | `_matrix_data` 的 `fixed=role in spec.fixed` 對 23 格自動為真；`_INVALID_MESSAGES["fixed_cell"]` 沿用                                                                                                                                                                                                                                                                                        |
| Service（純函式） | `check_submission`、`check_stored`、`_reason`        | `backend/app/modules/admin/service/matrix_rules.py`                         | 沿用           | 都讀 `spec.fixed`：送成開回 `fixed_cell`，已存成開算 `fixed_violations`。不改程式                                                                                                                                                                                                                                                                                                            |
| Service           | `AdminPermissionMatrixProvider`                      | `backend/app/modules/admin/service/matrix_provider.py`                      | 沿用           | 讀到 23 格中存成開的格會記 `roleMatrix=fixed_cell_invalid`（只記鍵與角色），回傳值不變，授權照舊因交集拒絕。docstring 的「固定格被改壞只可能來自直接改資料庫」在資料修正之後仍成立，不改                                                                                                                                                                                                     |
| Repository        | `AdminRolePermissionRepository`                      | `backend/app/modules/admin/repository.py`                                   | 沿用           | 不改                                                                                                                                                                                                                                                                                                                                                                                         |
| Model             | `AdminRolePermission`、`AdminRolePermissionVersion`  | `backend/app/modules/admin/models.py`                                       | 只改 docstring | `ck_admin_role_permission_fixed_cells` 的文字不變：`ADMIN_PERMISSION_KEYS` 只收 `fixed == {"user": False, "super_admin": True}` 的鍵，`ALWAYS_ALLOWED_PERMISSION_KEYS` 要 `fixed` 全為真，任務層的 `fixed` 全為假，兩者都不受影響，`test_check_constraints_match_migrations.py` 照舊通過。docstring 改成「CHECK 只管平台層的固定格」                                                         |
| Migration         | 資料修正 revision `reset_task_cells_outside_ceiling` | `backend/alembic/versions/<日期>_<rev>_reset_task_cells_outside_ceiling.py` | **新增**       | 接在目前的 head `c5917723a094` 之後（apply 開工時再確認 head）。自帶 23 格的字面清單，不 import 應用程式；見 §資料修正                                                                                                                                                                                                                                                                       |
| Schema            | `RoleMatrixCellData.fixed` 等                        | `backend/app/modules/admin/schemas.py`                                      | 沿用           | 形狀不變；23 格的 `fixed` 值由假變真                                                                                                                                                                                                                                                                                                                                                         |

**新增共用元件**：沒有（[R1](../../../docs/development/rules/agent-rules.mdx#r1-先搜尋再新增)）。搜過 `app/core/permissions.py`（`fixed`、`ceiling`、`applicable_cells`）、`app/modules/admin/service/matrix_rules.py`（固定格判斷都在 `_reason` 與 `check_stored`，都讀 `spec.fixed`）與 `app/modules/admin/models.py`（從登錄表推出的 CHECK 常數）。結論是登錄表已是固定格的唯一來源，只要它涵蓋 23 格，其他元件不必改，也不必另寫「上限外格」的 helper。

**跨模組取用**：沒有。本次只動 `core` 與 `admin`；`admin` 本來就從 `app.core.permissions` 讀登錄表（core 被所有模組 import，不需 `ignore_imports`）。不新增 `ignore_imports`，不新增稽核寫入，也不新增權限檢查（[ADR-003 的 D12](../../../docs/development/adr/003-backend-architecture.mdx#d12-跨模組呼叫只走-service-對-service-的公開函式)、[D13](../../../docs/development/adr/003-backend-architecture.mdx#d13-稽核紀錄的-model-與寫入函式放在-core)、[ADR-004 的 D6](../../../docs/development/adr/004-auth-and-security.mdx#d6-權限矩陣當授權輸入)）。

## 分層與類別

```mermaid
classDiagram
  direction LR
  class AdminRouter {
    <<router 沿用>>
    +get_role_matrix(grant AccessGrant, service RoleSettingsService) ApiResponse~RoleMatrixData~
    +update_role_matrix(body RoleMatrixUpdateRequest, grant AccessGrant, service RoleSettingsService) ApiResponse~RoleMatrixUpdateData~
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
    +diff_cells(stored Mapping, submitted Mapping) tuple~CellChange~
  }
  class AdminPermissionMatrixProvider {
    <<service 沿用>>
    +lookup(db AsyncSession, layer PermissionLayer, key PermissionKey, role_keys frozenset~str~) MatrixLookup
  }
  class AdminRolePermissionRepository {
    <<repository 沿用>>
    +get_version() int | None
    +all_cells() list~MatrixRow~
    +lock_version(expected int) bool
    +set_allowed(role_type str, role_key str, permission_key str, allowed bool, now datetime) bool
    +bump_version(expected int, now datetime) bool
  }
  class AdminRolePermission {
    <<model 只改 docstring>>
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
  class PermissionSpec {
    <<core.permissions 修改>>
    +key PermissionKey
    +layer PermissionLayer
    +section PermissionSection
    +enabled bool
    +initial Mapping~str, bool~
    +fixed Mapping~str, bool~
    +ceiling Mapping~str, bool~
  }
  class permissions_registry {
    <<core.permissions 修改>>
    -_task(key PermissionKey, section PermissionSection, leader bool, reviewer bool, annotator bool, ceiling Mapping~str, bool~, enabled bool) PermissionSpec
    +PERMISSION_REGISTRY Mapping~PermissionKey, PermissionSpec~
  }
  class Authorizer {
    <<core.authz 沿用>>
  }
  class reset_task_cells_outside_ceiling {
    <<alembic revision 新增>>
    +TASK_CELLS_OUTSIDE_CEILING tuple~tuple~str, str~~
    +upgrade() None
    +downgrade() None
  }
  AdminRouter --> RoleSettingsService : Depends
  RoleSettingsService ..> matrix_rules
  RoleSettingsService --> AdminRolePermissionRepository
  AdminPermissionMatrixProvider --> AdminRolePermissionRepository
  AdminRolePermissionRepository ..> AdminRolePermission
  AdminRolePermissionRepository ..> AdminRolePermissionVersion
  matrix_rules ..> permissions_registry : 讀 fixed
  RoleSettingsService ..> permissions_registry : 回應的 fixed
  AdminPermissionMatrixProvider ..> permissions_registry : WARNING 判斷
  Authorizer ..> permissions_registry : 讀 ceiling
  permissions_registry ..> PermissionSpec : fixed 由 ceiling 推出
  reset_task_cells_outside_ceiling ..> AdminRolePermission : UPDATE（不 import model）
  reset_task_cells_outside_ceiling ..> AdminRolePermissionVersion : UPDATE（不 import model）
```

Router 只呼叫 Service；Service 經 Repository 讀寫。`_task` 的簽章不變（本來就沒有 `fixed` 參數）：呼叫端只給 `ceiling`，傳給 `PermissionSpec` 的 `fixed` 從空的 `_NONE_FIXED` 改成由 `ceiling` 算出。migration 以 `sa.table()` 的輕量宣告寫兩張表，不 import model 或登錄表（已部署的 migration 不再修改，應用程式之後會變）。

### `_task` 推出 `fixed` 的規則

| `ceiling[role]`   | 進 `fixed` 嗎 | `fixed[role]` | 依據                                                                       |
| :---------------- | :------------ | :------------ | :------------------------------------------------------------------------- |
| `False`（上限外） | 進            | `False`       | 06-02 §固定格不能改 第 6 條                                                |
| `True`（上限內）  | 不進          | —             | 06-02 §固定格不能改 第 7 條；專案負責人 ×「以審核員身分審核」屬此列（Q41） |

推出之後 `initial` 不變：23 格的初始值本來就是關（#1019 的 `test_every_cell_that_starts_on_is_inside_the_ceiling` 已守），既有的 `test_a_fixed_cell_starts_at_its_permanent_value` 照舊通過。

## 關鍵情境

Sequence Diagram 的參與者到 Router 回傳回應為止，不畫畫面。授權的四段順序（`require_permission` 的第 1–3 步）與既有的 `401`、`403`、`409 ADMIN_ROLE_MATRIX_CONFLICT`、`422` 分支照 `backend-modules.mdx` §admin 的「讀整份矩陣」「帶版本儲存角色權限矩陣」兩張圖，這裡只畫到與本次有關的分支為止，未列的分支行為不變。

### Scenario: 上限外的任務層格固定關閉

S78。畫面上的鎖頭與「改不動」由前端依回應的 `fixed` 決定；後端這一側的責任是回應裡這 23 格都是 `allowed: false, fixed: true`，三種格（已啟用的鍵、待啟用的鍵、審核員在 PRD 同一列有 `R/E` 的鍵）走的是同一條路。硬送出的那一半見 S79。

```mermaid
sequenceDiagram
  participant C as Client（系統管理員）
  participant A as require_permission（core）
  participant RT as AdminRouter
  participant S as RoleSettingsService
  participant R as AdminRolePermissionRepository
  participant DB as 資料庫
  C->>A: GET /api/v1/role-matrix
  A->>A: 第 1–3 步：admin.role_settings.view、.manage
  alt 未登入
    A-->>C: 401 AUTH_REQUIRED
  else 不是系統管理員
    A-->>C: 403 PERMISSION_DENIED
  end
  A->>RT: AccessGrant
  RT->>S: get_matrix()
  S->>R: get_version()、all_cells()
  R->>DB: SELECT
  S->>S: check_stored(rows)：23 格都存成關，可信
  S->>S: _matrix_data：每格 fixed = role in PERMISSION_REGISTRY[key].fixed
  Note over S: 標記員 × task.detail.view、審核員 × task.delete（待啟用）、審核員 × annotation.exception.resolve（待啟用）都是 allowed false、fixed true
  S-->>RT: RoleMatrixData
  RT-->>C: 200 envelope，62 格，23 格 fixed 為真
```

### Scenario: 上限外的格送成開被拒絕

S79。送上的內容在碰資料庫之前就被 `check_submission` 擋下；已儲存的矩陣沒有任何改動。錯誤通知點名第一格、保留修改由前端依 `errors` 的順序處理（06-02 §儲存成功與失敗的回饋 第 8 條）。

```mermaid
sequenceDiagram
  participant C as Client（系統管理員）
  participant A as require_permission（core）
  participant RT as AdminRouter
  participant S as RoleSettingsService
  participant MR as matrix_rules
  C->>A: PUT /api/v1/role-matrix（version、cells 含 reviewer × task.detail.edit = true）
  A->>A: 第 1–3 步
  A->>RT: AccessGrant（之後 body 驗不過回 422 VALIDATION_FAILED）
  RT->>S: save_matrix(principal, request)
  S->>MR: check_submission(cells)
  MR->>MR: _reason：鍵在白名單、層級對、沒有重複；spec.fixed["reviewer"] 是 False，送上的是 True → fixed_cell
  alt 任一格不合法（含上限外的格送成開）
    MR-->>S: invalid 依顯示順序
    S-->>RT: RoleMatrixInvalidError（errors：field cells.reviewer.task.detail.edit、code fixed_cell）
    RT-->>C: 400 ADMIN_ROLE_MATRIX_INVALID，不碰資料庫
  end
```

同一條路也涵蓋 S75：「檢視任務詳情」的標記員格、「編輯任務設定」的審核員格與標記員格在本次之後都是固定格，送成開各得一筆 `fixed_cell`，依顯示順序第一筆是標記員 × 檢視任務詳情，行為與 S75 的 Then 一致。

### Scenario: 存檔裡上限外的格被打開也整份拒絕載入

S80。資料修正之後，這種存檔只可能來自直接改資料庫（或升版窗口內舊版程式的寫入，見 T3）。讀取不還原、不寫任何東西（06-02 §讀回的矩陣不合法時 第 3、4 條，Q5）。

```mermaid
sequenceDiagram
  participant C as Client（系統管理員）
  participant A as require_permission（core）
  participant RT as AdminRouter
  participant S as RoleSettingsService
  participant MR as matrix_rules
  participant R as AdminRolePermissionRepository
  participant DB as 資料庫
  C->>A: GET /api/v1/role-matrix
  A->>A: 第 1–3 步（只讀 admin.role_settings.* 的系統管理員格，不受標記員格影響）
  A->>RT: AccessGrant
  RT->>S: get_matrix()
  S->>R: get_version()、all_cells()
  R->>DB: SELECT
  DB-->>R: 標記員 × task.detail.view 的 allowed 為 true
  S->>MR: check_stored(rows)
  MR-->>S: fixed_violations = 1
  alt 已儲存的矩陣不可信
    S->>S: log WARNING roleMatrix=stored_invalid（只記各種問題的筆數）
    S-->>RT: RoleMatrixStoredInvalidError
    RT-->>C: 409 ADMIN_ROLE_MATRIX_STORED_INVALID，不回任何一格，不寫、不還原
  end
```

按儲存時才發現的同一種存檔（06-02 §儲存成功與失敗的回饋 第 11 條）走既有「帶版本儲存角色權限矩陣」的 `check_stored` 分支：鎖版本列後重讀、不可信即 rollback，回同一個 `409`。

### Scenario: 專案負責人的以審核員身分審核打得開

S82。後端這一側只保證那一格不是固定格：`ceiling["project_leader"]` 為真，所以 `_task` 不把它放進 `fixed`，回應裡是 `allowed: false, fixed: false`。切換與「有未儲存的變更」橫幅是畫面的事。

```mermaid
sequenceDiagram
  participant C as Client（系統管理員）
  participant RT as AdminRouter
  participant S as RoleSettingsService
  participant R as AdminRolePermissionRepository
  C->>RT: GET /api/v1/role-matrix（授權同 S78）
  RT->>S: get_matrix()
  S->>R: get_version()、all_cells()
  S->>S: check_stored 可信；project_leader 不在 annotation.review 的 fixed 裡
  S-->>RT: RoleMatrixData
  RT-->>C: 200，project_leader × annotation.review 為 allowed false、fixed false
```

### Scenario: 專案負責人的以審核員身分審核存得下

S83。上限內的格照一般儲存流程走，沒有新的分支。

```mermaid
sequenceDiagram
  participant C as Client（系統管理員）
  participant A as require_permission（core）
  participant RT as AdminRouter
  participant S as RoleSettingsService
  participant R as AdminRolePermissionRepository
  participant AU as AuditRecorder（core）
  participant DB as 資料庫
  C->>A: PUT /api/v1/role-matrix（version、cells 含 project_leader × annotation.review = true）
  A->>A: 第 1–3 步
  A->>RT: AccessGrant
  RT->>S: save_matrix(principal, request)
  S->>S: check_submission：那一格不在 fixed 裡，沒有不合法的格
  S->>R: lock_version(expected)
  alt 版本不符
    RT-->>C: 409 ADMIN_ROLE_MATRIX_CONFLICT
  end
  S->>R: all_cells()（鎖住之後重讀）
  S->>S: check_stored 可信；diff_cells 只有這一格
  S->>R: set_allowed(task, project_leader, annotation.review, true, now)
  S->>R: bump_version(expected, now)
  S->>AU: record(role_permission.updated，cells 一筆 before false、after true)
  S->>DB: commit
  RT-->>C: 200，changed 為真，新版本；那一格 allowed true、fixed false
```

### Scenario: 待啟用的鍵仍有適用列

S40（改寫過的 Then；clarification Q2 決議納入本次）。五個待啟用鍵的 14 個適用格都在、算進 62 格，回應的 `keys[].enabled` 為假但格上沒有待啟用的標示；其中 8 格是上限外的固定格，其餘 6 格（平台層 2 格是平台層固定格，任務層 4 格是專案負責人格）依固定格與否決定能不能改。

```mermaid
sequenceDiagram
  participant C as Client（系統管理員）
  participant RT as AdminRouter
  participant S as RoleSettingsService
  participant MR as matrix_rules
  participant R as AdminRolePermissionRepository
  C->>RT: GET /api/v1/role-matrix（授權同 S78）
  RT->>S: get_matrix()
  S->>R: all_cells()
  S-->>RT: 62 格；task.delete 的 reviewer、annotator 為 fixed true，project_leader 為 fixed false
  RT-->>C: 200
  C->>RT: PUT /api/v1/role-matrix（project_leader × task.delete = false；待啟用鍵的其他格可以不送）
  RT->>S: save_matrix(principal, request)
  S->>MR: check_submission：待啟用的鍵缺格不算 missing；那一格不在 fixed 裡
  alt 送上 reviewer × task.delete = true
    S-->>RT: RoleMatrixInvalidError（fixed_cell）
    RT-->>C: 400 ADMIN_ROLE_MATRIX_INVALID
  end
  S->>S: 鎖版本、重讀、diff、寫入、版本加一、稽核、commit（同 S83）
  RT-->>C: 200，changed 為真
```

### Scenario: 升版時把已存成開的上限外任務層格改成關

這一條沒有規格書的驗收標準（規格 06-02 沒有升版修正的規則，見 system-analysis 需求矛盾 C1）；名稱與 specs 的 Scenario 相同，依 clarification Q1 的決議設計。它不是 HTTP 請求，參與者是部署時執行的 Alembic。

```mermaid
sequenceDiagram
  participant OP as 部署（alembic upgrade head）
  participant M as revision reset_task_cells_outside_ceiling
  participant DB as 資料庫
  OP->>M: upgrade()（Alembic 開的交易內）
  M->>M: now = datetime.now(UTC)，只取一次
  loop 23 格（字面清單）
    M->>DB: UPDATE admin_role_permission SET allowed = false, updated_at = :now WHERE role_type = 'task' AND role_key = :role AND permission_key = :key AND allowed = true
    DB-->>M: rowcount（0 或 1）
  end
  alt 合計改到 ≥ 1 格
    M->>DB: UPDATE admin_role_permission_version SET version = version + 1, updated_at = :now WHERE id = 1
    M->>M: log INFO roleMatrix=ceiling_cells_reset cells=<筆數>（不記哪一格、不記值）
  else 一格都沒改到
    M->>M: 不動版本列、不記 log
  end
  Note over M,DB: 不寫 audit_events；其他種類的損壞（白名單外的鍵、缺列、錯層、平台層固定格）不碰
  M-->>OP: 完成；任一敘述失敗則整個交易 rollback、版本維持升版前
```

## 資料修正

| 項目        | 做法                                                                                                                                                                                                                                                                                                                                |
| :---------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 範圍        | 只改 23 格中 `allowed` 為真的列，改成假，`updated_at` 設為這次升版的 `now`。缺列不補（待啟用的鍵本來可以缺列），其他格不碰                                                                                                                                                                                                          |
| 版本        | 有改到至少一格才把版本加一；一格都沒改到不動。依 06-02 §資料欄位「矩陣版本」的「真的沒變更就不遞增」，也讓升版前開著編輯模式的人在下一次儲存時拿到衝突、重新載入，而不是用舊版本覆寫                                                                                                                                                |
| 版本列不在  | `UPDATE … WHERE id = 1` 改到 0 列，不建立版本列。版本列不在是另一種損壞，授權第 3 步本來就一律拒絕，修復走資料庫維運（`backend-modules.mdx` §admin 授權第 3 步讀矩陣）                                                                                                                                                              |
| 稽核        | 不寫 `audit_events`：這是系統升版，不是系統管理員的操作（clarification Q1）。操作紀錄抽屜因此看不到這次修正；`updated_at` 與版本號會變                                                                                                                                                                                              |
| log         | 改到時記一行 INFO，只有筆數，不記格與值                                                                                                                                                                                                                                                                                             |
| 23 格的來源 | migration 自帶字面清單 `TASK_CELLS_OUTSIDE_CEILING`（`(role_key, permission_key)`），不 import 登錄表。與登錄表的一致性由測試守（見 §一致性檢查）                                                                                                                                                                                   |
| 寫法        | `sa.table("admin_role_permission", sa.column("role_type", sa.String), sa.column("role_key", sa.String), sa.column("permission_key", sa.String), sa.column("allowed", sa.Boolean), sa.column("updated_at", sa.DateTime(timezone=True)))` 與版本表同理；`op.get_bind().execute(update(...))`，布林與時間都經綁定參數，不寫 SQL 字面值 |
| `downgrade` | 不做任何事（只有 docstring 說明）：升版前存成開的值沒有留下，而且那些值授權一律當關，還原只會重新做出不能載入的存檔。`downgrade` 本身可執行、不報錯，所以往更早的 revision 降版的鏈不會斷                                                                                                                                           |
| 交易        | 在 Alembic 為這次 upgrade 開的交易裡；23 個 `UPDATE` 與版本 `UPDATE` 同進同退                                                                                                                                                                                                                                                       |

## 一致性檢查

#1019 移交第 1 項要守「任務層固定關的格」等於「PRD 上限外的格」。本設計讓前者由後者推出，所以程式裡只有一份手寫的資料（`ceiling`）；另外兩份字面值各有一個用途、各由一支測試對回登錄表：

| 資料                                      | 誰手寫                  | 守它的測試                                                                                                                                                                                                                                                                               | 位置                                                                                                   |
| :---------------------------------------- | :---------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------- |
| `PermissionSpec.ceiling`                  | 登錄表，唯一的程式來源  | 既有 `test_the_task_layer_has_exactly_the_23_cells_outside_the_ceiling`：與照規格 06-02 §固定格不能改 第 6 條抄的 23 格比對                                                                                                                                                              | `backend/tests/unit/test_permission_registry.py`                                                       |
| `PermissionSpec.fixed`（任務層）          | 不手寫，由 `_task` 推出 | 新增 `test_task_layer_fixed_cells_are_exactly_the_cells_outside_the_ceiling`：`{(role, key) for 任務層 spec for role in spec.fixed}` 等於 `_outside("task")`，且每個值都是 `False`；另把既有 `FIXED` 常數補上 23 格，`test_fixed_cells_are_exactly_the_06_02_fixed_cells` 照舊與規格比對 | 同上                                                                                                   |
| migration 的 `TASK_CELLS_OUTSIDE_CEILING` | 已部署後不能改的字面值  | 新增單元測試：以 `ast` 讀 migration 檔（不 import，做法同 `test_check_constraints_match_migrations.py`），集合等於 `_outside("task")`；另加整合測試在兩種資料庫上驗升版結果                                                                                                              | `backend/tests/unit/test_check_constraints_match_migrations.py` 或同目錄新檔；整合見 §對既有測試的影響 |

規格的 23 格表是需求，不是程式資料；測試照它手抄是刻意的（既有測試的 docstring 已寫明「刻意不從登錄表推出」）。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`

| 節                                  | 異動                 | 摘要                                                                                                                                                                                              |
| :---------------------------------- | :------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| §admin（開頭說明）                  | 新增一段             | 固定格的兩種來源：平台層 12 格逐鍵寫，任務層 23 格由 `ceiling` 推出、一律固定關；儲存、可信判斷、回應的 `fixed` 都涵蓋；升版有一個資料修正 revision，有改到才加版本、不寫稽核、`downgrade` 不還原 |
| §admin §分層與類別（圖下說明）      | 改寫一句             | CHECK 只管平台層的固定格；任務層 23 格不加 CHECK，由應用層擋、授權本來就取交集                                                                                                                    |
| §`core/` 各模組 `permissions.py` 列 | 改寫一句             | 任務層的固定格由上限推出（`_task` 本來就沒有 `fixed` 參數，簽章不變）；平台層逐鍵寫                                                                                                               |
| §已知限制                           | 刪除一列             | 「角色設定還擋不住 PRD 上限外的任務層格」                                                                                                                                                         |
| §決策紀錄                           | 新增 2026-12-11 一列 | 規劃，待實作後依程式校正                                                                                                                                                                          |

`error-codes.mdx` 與 `endpoint-authorization.mdx` 留到 api-contract 處理（`ADMIN_ROLE_MATRIX_INVALID` 的觸發條件與 `fixed` 的語意）。

## 資料模型異動

- 字典：`docs/diagrams/architecture/data-table-dictionary.mdx`
- ER：`docs/diagrams/architecture/database-schema.er.json`（`allowed` 的 note 已同步；`pnpm check:er` 通過）

| 表                              | 異動                                                                                                         | 欄位／索引                                                                            | 波及的表（依字典 FK 與被參照） | Alembic migration 可逆                                                   | SQLite 與 PostgreSQL 的差異                                                                                                                                                                                                                                                                                             |
| :------------------------------ | :----------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------ | :----------------------------- | :----------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `admin_role_permission`         | **資料修正**，沒有 schema 變更；字典的 `allowed` 限制寫明 CHECK 只管平台層的固定格，寫入者加上升版的資料修正 | 欄、索引、CHECK 都不變；23 格中存成開的列 `allowed` 改成假、`updated_at` 改成升版時間 | 無：沒有 FK，也沒有被參照      | 不可逆：`downgrade` 不還原資料（理由見 §資料修正），但可執行，降版鏈不斷 | 布林：綁定參數經 `sa.Boolean`，SQLite 存 0／1、PostgreSQL 存 `boolean`，`allowed = true` 的條件由 SQLAlchemy 依方言產生。時間：`sa.DateTime(timezone=True)`，SQLite 存文字、PostgreSQL 存 `timestamptz`，都寫 UTC。並發：升版時應用程式應已停止；PostgreSQL 的 `UPDATE` 取列鎖，SQLite 取資料庫寫鎖，兩者都在一個交易內 |
| `admin_role_permission_version` | **資料修正**：有改到格才把版本加一                                                                           | 欄、CHECK 都不變                                                                      | 無                             | 不可逆，同上                                                             | 同上；`version = version + 1` 兩者相同，`version_positive` CHECK 不受影響                                                                                                                                                                                                                                               |

不加資料庫 CHECK 的取捨見 T1。

## 給使用者的介面說明

本次修改 `backend/app/core/permissions.py` 的 `PermissionSpec.fixed`（任務層的值由 `ceiling` 推出）與私有的 `_task`。

| 項目                     | 說明                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| :----------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 例外：拒絕還是故障       | 登錄表在 import 時建好，不丟任何執行期例外。`_task` 是模組內的私有建構函式，沒有呼叫端傳入的 callback 或驗證器；`ceiling` 少一個角色時 `zip(..., strict=True)` 在 import 時丟 `ValueError`，屬程式錯誤（伺服器根本起不來），不是使用者可修正的拒絕。讀 `fixed` 的呼叫端照舊：送上的值與固定值不同由 `admin` 的 `check_submission` 轉成使用者可修正的 `400 ADMIN_ROLE_MATRIX_INVALID`（`fixed_cell`）；已儲存的值不同由 `check_stored` 轉成 `409 ADMIN_ROLE_MATRIX_STORED_INVALID`，那是資料損壞，使用者在產品內修不了 |
| 同步或 async             | 純資料，同步讀，不做 I/O                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 失敗後誰重試或清理       | 沒有失敗路徑要清理。存檔與 `fixed` 不符時，修資料是部署的事：升版時由資料修正 revision 處理一次；之後再出現只可能是直接改資料庫，修復走資料庫維運                                                                                                                                                                                                                                                                                                                                                                     |
| 生命週期與可跨越的邊界   | 登錄表在 process 內不變、唯讀（`MappingProxyType`），API 與 worker 都能讀。`fixed` 與 `ceiling` 只能改程式、經審查才變，不能從資料庫或請求改。任務層的 `fixed` 與 `ceiling` 在同一個 `PermissionSpec` 裡、由同一次 `_task` 呼叫產生，不會一個新一個舊                                                                                                                                                                                                                                                                 |
| 下一個已知呼叫者怎麼呼叫 | 新增任務層權限鍵時照舊呼叫 `_task(key, section, leader, reviewer, annotator, ceiling=_inside(...), enabled=False)`，`_task` 沒有 `fixed` 參數，不必另寫；上限外的格自動成為固定關，角色設定與授權一起生效。新鍵的上限外格若在已部署的矩陣裡有列，要附一個資料修正或 seed revision（新鍵的 migration 本來就要寫它的適用格，初始值寫關即可）。平台層的新鍵仍用 `_system(..., fixed=...)` 逐鍵寫                                                                                                                         |

## 權限檢查點

| 檢查點                                                    | 層                        | 檢查什麼                                                                      | 本次                      |
| :-------------------------------------------------------- | :------------------------ | :---------------------------------------------------------------------------- | :------------------------ |
| `require_permission(admin.role_settings.view)`、`.manage` | Router 的依賴（core）     | 第 1–3 步：登入與帳號狀態、系統角色、兩格（系統管理員固定開、平台成員固定關） | 不變                      |
| `check_submission`                                        | Service（`matrix_rules`） | 五個拒絕條件；「違反固定格」由 `spec.fixed` 判斷，本次涵蓋 23 格              | 範圍擴大，程式不變        |
| `check_stored`                                            | Service（`matrix_rules`） | 已儲存的矩陣是否可信；固定格的值不對就整份不可信                              | 範圍擴大，程式不變        |
| 授權第 3 步與 `TaskCells.allows`                          | core（`authz.py`）        | 存的值與 `ceiling` 取交集，上限外的格一律當關                                 | 不變（#1019），作縱深防禦 |

- 權限沒有超出 PRD §權限矩陣：本次只把上限外的格鎖在關，是收窄，不是放寬。專案負責人 ×「以審核員身分審核」在上限內（PRD 專案負責人「04 標記清單與標記工作區（審核與仲裁）」`R/E`；06-02 Q41）
- 欄位遮蔽：角色設定的兩個端點只有系統管理員到得了，回應沒有遮蔽欄位；本次不改回應形狀
- 測試集答案：本次不新增任何讀取面，矩陣不含任務資料，也沒有讀答案的格（PRD §不是角色的讀取對象）。標記員是平台成員，在授權第 3 步就被擋在角色設定之外（既有 `[答案隔離]` 測試涵蓋）。無風險

## 對既有測試的影響

目前大量的儲存測試拿「審核員 × `dataset.export`」當「改一格」的例子，那一格在 23 格內，本次之後送成開會回 `400`。建議一律換成**專案負責人 × `annotation.review`**：已啟用的鍵裡唯一在上限內、初始為關的格，`before: false, after: true` 的斷言形狀不變，也順帶涵蓋 S83。

| 範圍         | 檔案                                                                                                                                                                     | 改法                                                                                                                                                                                                                                                                                                                                                                                | 負責角色（提給 tasks）             |
| :----------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------- |
| 後端單元     | `backend/tests/unit/test_permission_registry.py`                                                                                                                         | `FIXED` 補 23 格；新增 §一致性檢查 的測試                                                                                                                                                                                                                                                                                                                                           | backend-developer                  |
| 後端單元     | `backend/tests/unit/admin/test_matrix_rules.py`                                                                                                                          | 新增：23 格逐格參數化送成開回 `fixed_cell`、存成開算 `fixed_violations`；專案負責人 × `annotation.review` 送成開不擋                                                                                                                                                                                                                                                                | backend-developer                  |
| 後端單元     | `backend/tests/unit/test_check_constraints_match_migrations.py`（或同目錄新檔）                                                                                          | migration 字面清單等於登錄表的上限外格                                                                                                                                                                                                                                                                                                                                              | backend-developer                  |
| 後端整合     | `backend/tests/integration/admin/test_role_matrix_save.py`、`test_role_matrix_changes.py`、`test_role_matrix_save_failures.py`                                           | 換掉「審核員 × `dataset.export`」                                                                                                                                                                                                                                                                                                                                                   | backend-developer                  |
| 後端整合     | `backend/tests/integration/admin/test_role_matrix_read.py`、`test_role_matrix_save_rules.py`                                                                             | 新增 S78（23 格 `fixed` 為真）、S79、S80、S82、S83、S40 的端點層測試，兩種資料庫                                                                                                                                                                                                                                                                                                    | backend-developer                  |
| 後端整合     | `backend/tests/integration/admin/test_admin_permission_schema.py`（`FIXED_CELLS`，約 262–279 行）                                                                        | `FIXED_CELLS` 由 `spec.fixed` 推出，本次之後多出 23 個任務層格；`test_fixed_cell_cannot_be_changed` 以 `role_type="system"` 寫入（約 116–123 行），那 23 例 `UPDATE` 改到 0 列、不丟 `IntegrityError` 而失敗。改成只收 `spec.layer == "system"` 的固定格，docstring 已寫「Every fixed platform cell」，與意圖一致；`CHANGEABLE_CELLS` 也由 `spec.fixed` 推出，23 格自動移出，不必改 | dba                                |
| 後端整合     | `backend/tests/integration/admin/test_role_matrix_read.py`（約 136–137 行）                                                                                              | `test_fixed_cells_are_marked_and_hold_their_fixed_values` 斷言 `len(fixed) == 12`，本次之後是 35。改成分兩個斷言：系統角色欄的固定格 12 格、任務角色欄的固定格 23 格且值都是關                                                                                                                                                                                                      | backend-developer                  |
| 後端整合     | 新檔 `backend/tests/integration/admin/test_task_fixed_cells_storage.py`                                                                                                  | 「任務層的固定格由儲存規則擋，資料庫層不擋」：23 格逐格參數化，以 `role_type="task"` 直接 `UPDATE` 成開不丟 `IntegrityError`、讀回為開（T1 的決定被測試釘住，之後有人加 CHECK 會失敗、必須先改設計）；用 `matrix_db` 起手與收尾。不加進 `test_admin_permission_schema.py`，它已 318 行                                                                                              | dba                                |
| 後端整合     | 新檔 `backend/tests/integration/admin/test_ceiling_cells_migration.py`                                                                                                   | 在 head 把 23 格中幾格寫成開，`downgrade -1` 再 `upgrade head`：那幾格變關、版本加一、其他格與 `audit_events` 不變；全部是關時版本不動；`downgrade` 不還原。用 `matrix_db` 起手與收尾，配合 `pytest-xdist` 每個 worker 各自的資料庫                                                                                                                                                 | dba                                |
| #1019 的測試 | `backend/tests/integration/test_authz_task_ceiling.py`、`test_authz_task_matrix.py`、`backend/tests/unit/test_authorizer_ceiling.py`                                     | **不改**：不加 CHECK，「把上限外的格存成開」仍寫得進資料庫（移交第 3 項因此不需改造）                                                                                                                                                                                                                                                                                               | —                                  |
| 前端         | `frontend/src/test/role-matrix-fixtures.ts` 及用到它的 `role-settings-save.test.tsx`、`role-audit-log-sheet.test.tsx`、`use-matrix-draft.test.ts`、`app/router.test.tsx` | 夾具的 23 格 `fixed` 改真；改格的例子換掉                                                                                                                                                                                                                                                                                                                                           | frontend-developer（ui-design 定） |
| e2e          | `e2e/admin/role-settings.spec.ts`、`role-settings-acceptance.spec.ts`、`admin-refetch-acceptance.spec.ts`                                                                | 三處在畫面上切「審核員 × 下載/匯出資料結果」，本次之後鎖住，要換格                                                                                                                                                                                                                                                                                                                  | frontend-developer（ui-design 定） |

## 技術待決與取捨

| #   | 問題                                                                | 決定或提案                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | 影響                                                                   |
| :-- | :------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------- |
| T1  | **要不要用資料庫 CHECK 鎖住 23 格**（#1019 design R5、移交第 3 項） | **決定：不加。** 加的好處是直接改資料庫也寫不進去，與平台層固定格一致。不加的理由：(1) 安全不靠它，授權第 3 步與 `TaskCells.allows` 已取交集，存成開也不會放行；(2) 儲存路徑與資料修正已關掉產品內的兩條來源；(3) S80 要在真資料庫上重現，加了 CHECK 之後整合測試與人工驗收都得繞過約束或改用替身，#1019 的兩組「存成開」測試也要改造；(4) CHECK 會是 23 組 `(role_key, permission_key)` 的長條件，模型與 migration 要逐字一致，登錄表的上限一動就要新 revision；SQLite 改 CHECK 還要 batch 重建表。代價：平台層固定格有 CHECK、任務層沒有，直接改資料庫做得出 S80 的狀態——那正是 S80 規定要整份拒絕載入的情形 | 字典與 `backend-modules.mdx` 已寫明 CHECK 只管平台層；#1019 的測試不改 |
| T2  | 資料修正要不要無條件把版本加一                                      | **決定：有改到才加**（見 §資料修正）。與 06-02「真的沒變更就不遞增」一致                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | clarification Q1 已採用                                                |
| T3  | 升版窗口內，舊版程式仍在跑時把 23 格存成開                          | 不另防。部署的升版順序是先停舊版、跑 migration、再起新版；若沒有停，結果就是 S80 的狀態，載入整份拒絕、授權照樣當關，不會越權                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | 部署文件不需改；acceptance 的人工步驟照「停、升版、起」寫              |
| T4  | migration 的交易與 session                                          | migration 在 Alembic 的同步連線與它開的交易內執行，與 API 的 `AsyncSession`、worker 的同步 `Session` 都無關；`env.py` 的 `render_as_batch` 對 `UPDATE` 沒有影響                                                                                                                                                                                                                                                                                                                                                                                                                                                | 無                                                                     |
| T5  | `pytest-xdist`（#938）同時進行                                      | 新的 migration 整合測試會 `downgrade`／`upgrade`，只能動自己 worker 的資料庫；照既有 `run_alembic` 與 `matrix_db` 的做法，測完回到 head 與初始矩陣                                                                                                                                                                                                                                                                                                                                                                                                                                                             | tasks 寫明測試起手與收尾                                               |
| T6  | 效能                                                                | 23 個單列 `UPDATE` 加一個版本 `UPDATE`，只在升版時跑一次；角色設定的讀寫沒有多出查詢                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | 無                                                                     |

### system-analysis 待決問題的處理

| sa 待決          | clarification 決議（Q1–Q3，2026-12-11）                                                                                                                   | 本設計怎麼落地                                                                                                                                                                              |
| :--------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1 升版資料修正   | 要：一次性資料修正，把存成開的 23 格改成關、有改到才讓版本前進，`downgrade` 不還原，不寫稽核；讀回不合法的執行期規則（06-02 §讀回的矩陣不合法時、Q5）不變 | §資料修正、§關鍵情境「升版時把已存成開的上限外任務層格改成關」；版本「有改到才前進」見 T2。需求矛盾 C1 的定性（升版修正是部署步驟、不是畫面行為，Q20 的前提改變）見 clarification Q1 的理由 |
| 2 S40            | 納入本次                                                                                                                                                  | §關鍵情境「待啟用的鍵仍有適用列」；測試見 §對既有測試的影響                                                                                                                                 |
| 3 PRD 字面與 Q41 | 維持 06-02 Q41，不改                                                                                                                                      | 專案負責人 × `annotation.review` 初始為關、在上限內、不是固定格；本設計不動                                                                                                                 |
