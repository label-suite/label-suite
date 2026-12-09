# System Design

本次後端只有一處改動：`RoleSettingsService.save_matrix` 寫稽核紀錄時，改用同一次取得的 `now`。沒有新端點、沒有資料模型異動、沒有 `app/core/` 異動。前端的重構二、三不屬於後端設計，畫面部分由 `ui-design.md` 處理；本檔只在「依賴 clarification 的設計點」寫分層分析。

依據（無 `docs/specs/` 規格頁可追溯，改引規則條號）：[backend-agent-rules B13](../../../docs/development/rules/backend-agent-rules.mdx#b13-可測的時鐘)、[backend-agent-rules B4](../../../docs/development/rules/backend-agent-rules.mdx)（交易由 service 擁有，本次不動）、既有實作 `backend/app/modules/account/service/user_admin.py`。

## 分層與類別

這次只動 Service 一層。Router、Repository、Model、Pydantic schema 都不動。沿用 `app/core/` 既有元件，不新增共用元件：`AuditRecorder`（`app/core/audit.py`，建構子已有 `clock` 參數）、`Clock` 與 `utc_now`（`app/core/clock.py`）、`AUDIT_REGISTRY` 與 `AuditRegistry`（`app/core/audit_registry.py`）。搜尋過 `backend/app/modules/` 與 `backend/app/core/`：「把同一個 `now` 交給 recorder」的做法在 `UserAdminService` 已有（`AuditRecorder(registry=self._registry, clock=lambda: now)`），本次比照，不另做 helper（[R1](../../../docs/development/rules/agent-rules.mdx#r1-先搜尋再新增)，只有兩處、概念相同但不到值得抽出的程度）。

設計決定：建構子的 `recorder: AuditRecorder | None` 參數換成 `registry: AuditRegistry = AUDIT_REGISTRY`，每次 `save_matrix` 取 `now` 後現建 recorder。理由：若保留可注入的 `recorder`，呼叫端注入的 recorder 自帶時鐘，仍可能與 `now` 不一致，同一個缺口換個形式留著。已查證沒有任何呼叫端傳過 `recorder=`（`backend/app`、`backend/tests` 皆無；唯一建構處是 `get_role_settings_service` 的 `RoleSettingsService(db)`），所以換掉不影響既有呼叫。

```mermaid
classDiagram
  class RoleSettingsService {
    <<修改>>
    -AsyncSession _db
    -AdminRolePermissionRepository _matrix
    -AuditRegistry _registry
    -Clock _clock
    +__init__(db AsyncSession, *, matrix AdminRolePermissionRepository, registry AuditRegistry, clock Clock) None
    +get_matrix() RoleMatrixData
    +save_matrix(principal Principal, request RoleMatrixUpdateRequest) RoleMatrixUpdateData
    -_save(principal Principal, expected int, submitted Mapping, now datetime) RoleMatrixUpdateData
  }
  class AuditRecorder {
    <<core.audit，沿用>>
    +__init__(*, registry AuditRegistry, clock Clock) None
    +record(session AsyncSession, entry AuditEntry) AuditEvent
  }
  class AdminRolePermissionRepository {
    <<沿用，不動>>
    +set_allowed(role_type, role_key, permission_key, allowed, now datetime) bool
    +bump_version(expected int, now datetime) bool
  }
  RoleSettingsService --> AdminRolePermissionRepository
  RoleSettingsService ..> AuditRecorder : 每次儲存現建，clock 固定回傳同一個 now
```

`_save` 的簽章已經帶 `now`，只需把「建 recorder」放進 `_save`（或由 `save_matrix` 傳入 recorder），並以 `recorder.record(...)` 取代 `self._recorder.record(...)`。實作細節（放哪個函式）留給 `backend-developer`，只要求 `occurred_at` 與 `set_allowed`、`bump_version` 收到的是同一個 `now` 物件。

## 關鍵情境

本改動沒有 `docs/specs/` 的 Scenario 可引用（待決 6 的 specs 來源寫法依 clarification，暫採「來源：backend-agent-rules B13」）。情境名稱依本單自己的驗收目標命名。

### Scenario: 儲存角色權限矩陣時，稽核紀錄的發生時間與資料列時間一致

行為對外不變：成功回 `200`，錯誤回應與順序不變。圖只標出時間從哪來。

```mermaid
sequenceDiagram
  participant C as Client
  participant A as require_permission（core）
  participant RT as AdminRouter
  participant S as RoleSettingsService
  participant R as AdminRolePermissionRepository
  participant AU as AuditRecorder（core）
  participant DB as 資料庫
  C->>A: PUT /api/v1/role-matrix（version、cells）
  A->>RT: AccessGrant（401、403 都在這之前；本次不改）
  RT->>S: save_matrix(principal, request)
  S->>S: now = self._clock()（整次儲存只取這一次）
  S->>S: check_submission(cells)
  alt 五個拒絕條件任一成立
    S-->>RT: RoleMatrixInvalidError
    RT-->>C: 400 ADMIN_ROLE_MATRIX_INVALID
  end
  S->>R: lock_version(expected)
  alt 版本不符或寫入衝突
    RT-->>C: 409 ADMIN_ROLE_MATRIX_CONFLICT
  end
  S->>S: diff_cells(stored, submitted)
  alt 沒有差異
    S->>DB: rollback（不寫資料、不寫稽核）
    RT-->>C: 200，changed 為假
  else 有差異
    S->>R: set_allowed(..., now)
    S->>R: bump_version(expected, now)
    S->>AU: AuditRecorder(registry, clock=lambda: now).record(db, role_permission.updated)
    AU->>DB: INSERT audit_events（occurred_at = now）
    S->>DB: commit（資料列、版本列、稽核同一個 now）
    RT-->>C: 200，changed 為真
  end
```

沒有遮蔽欄位的處理點：回應內容與本次改動無關。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`

| 節                                          | 異動     | 摘要                                                                                                   |
| :------------------------------------------ | :------- | :----------------------------------------------------------------------------------------------------- |
| §admin 的 `service/` 檔案表                 | 修改     | `role_settings.py` 一列：建構子收 `registry` 取代 `AuditRecorder`，稽核紀錄每次儲存以同一個 `now` 現建 |
| §admin 的「帶版本儲存角色權限矩陣」Sequence | 修改     | `record` 一步標明 `occurred_at` 用同一個 `now`                                                         |
| §決策紀錄                                   | 新增一列 | 記錄上述異動，連到 B13                                                                                 |

## 資料模型異動

本次無資料模型異動。`audit_events.occurred_at` 與 `admin_role_permissions.updated_at`、版本列 `updated_at` 的欄位定義都不變，只是寫入時取值的來源統一。沒有 migration，因此沒有 SQLite 與 PostgreSQL 的差異需要處理。

## 給使用者的介面說明

本次無共用元件異動（`app/core/` 不動；`AuditRecorder` 的 `clock` 參數與 `Clock` 型別都是既有的）。

## 權限檢查點

不變。授權仍由 `require_permission(admin.role_settings.view)` 與 `require_permission(admin.role_settings.manage)` 在 Router 之前完成，service 不判斷角色。不涉及測試集答案：稽核紀錄的 `details` 只含矩陣格子差異，與本次改動無關。

## 測試要點（回應待決 6）

查證結果：`backend/tests` 中沒有任何測試替角色設定的 `RoleSettingsService` 注入 `recorder`。

- `tests/integration/admin/test_role_matrix_save_failures.py:158` 直接建構 `RoleSettingsService(role_db, matrix=_VanishingVersion(role_db))`，沒傳 `recorder`、也沒傳 `clock`。
- 其餘 `test_role_matrix_*.py` 都經 HTTP 走 `get_role_settings_service`（`RoleSettingsService(db)`），用預設 recorder 與預設時鐘。
- `test_role_matrix_changes.py` 裡出現的 `AuditRecorder(clock=lambda: at)` 是測試自己造稽核列來測讀取與清除，不經過 `RoleSettingsService`。

所以把建構子的 `recorder` 換成 `registry` 對既有測試相容，不需要改任何既有測試。

新增的測試（放 `backend/tests/integration/admin/test_role_matrix_save.py`，與既有儲存測試同檔）：

| 要點           | 做法                                                                                                                                                                                                                                                                                                |
| :------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 一致性         | 以 `RoleSettingsService(role_db, clock=lambda: T)` 直接建構（與 `test_role_matrix_save_failures.py:158` 同寫法），`T` 取一個與真實現在相差很遠的固定時間（如 2020 年），呼叫 `save_matrix` 改一格；之後斷言 `audit_events.occurred_at`、被改格的 `updated_at`、版本列的 `updated_at` 三者都等於 `T` |
| 改動前會失敗   | 改程式前先跑，應在 `occurred_at` 那一條失敗（預設 recorder 讀真實時間），確認測試真的鎖住缺口                                                                                                                                                                                                       |
| 沒有差異的儲存 | 同一個固定時鐘送沒有差異的內容，斷言沒有新增 `audit_events`、版本不加；證明改動沒讓無差異路徑多寫東西                                                                                                                                                                                               |
| 取一次時間     | 時鐘用會計次的 callable，斷言整次儲存只呼叫一次（B13「每次儲存只取一次 `now`」）                                                                                                                                                                                                                    |
| 時區比較       | 比較時沿用同檔既有的 `populate_existing` 讀法與 aware／naive 處理（SQLite 讀回的 datetime 沒有時區），不另發明                                                                                                                                                                                      |

既有測試全數通過是「行為不變」的判準。這次沒有新增 HTTP 層測試，因為對外回應不變。

## 技術待決問題

- 交易邊界與 session：不變。API 的 async session 由 service commit 或 rollback（B4），worker 的 sync session 與本次無關。
- 效能：不變。現建 `AuditRecorder` 只是建一個無狀態物件，每次儲存一個，可忽略。

## 依賴 clarification 的設計點

### 待決 3：中性通知型別放哪一層（只提分析，定案留給 clarification）

依 clarification 待決第 3 條，暫採 **放 `frontend/src/components/ui/toast.tsx`**（與既有的 `ToastVariant`、`ToastPlacement` 同檔）。

現況：三份平行定義是 `frontend/src/features/admin/notice.ts` 的 `AdminNotice`、`frontend/src/features/app-shell/toast-store.ts` 的 `ToastRequest`、`frontend/src/components/app-shell/types.ts` 的 `ShellNotice`。欄位相同（`variant`、`message`、`description?`、`traceId?`、`placement?`），`ShellNotice` 多一個必填 `key`。`AdminNotice` 與 `ToastRequest` 的 `variant` 已是 `ToastVariant`，`ShellNotice` 則寫死四個字面值；`components/ui/toast.tsx` 的 `toastVariantValues` 是 `success`、`info`、`warning`、`error` 四個，與 `ShellNotice.variant` 寫死的四個字面值完全一致，所以收斂不改行為（回應待決 4：集合一致，可安全改為取自 `ToastVariant`）。

| 選項                                                     | 對照 F1                                                                                                                                                                                               | 對照 F5 與 architecture                                                                                                                   | 結論                                                                                                                |
| :------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------ |
| A. `components/ui/toast.tsx`                             | `features/admin` 與 `features/app-shell` 往下 import `components/` 合法；`components/app-shell/` 已經 import `@/components/ui/toast`，不新增方向。型別不認識業務，符合 `components/ui/`「不知道業務」 | F5：同一個概念（一則 toast 的內容）放在 toast 元件旁，`ToastVariant`、`ToastPlacement` 已在那裡；architecture.mdx §前端的分層沒有新增例外 | 不違反任何條文；共用層異動只多 `components/ui/toast.tsx` 一檔，它本來就是共用層                                     |
| B. `lib/`                                                | F1 規定 `lib/` 只靠第三方、不能 import 上層，所以它不能 import `components/ui/toast` 的 `ToastVariant`、`ToastPlacement`；要放 `lib/` 就得先把這兩個型別搬進 `lib/`，toast 元件反過來 import `lib/`   | `lib/` 的定位是 `cn()`、日期、型別 guard 這類工具；一個 toast 通知的資料形狀是 UI 概念，不是通用工具                                      | 可行但範圍變大（搬型別、改 toast 元件與測試的 import），且與 `lib/` 的定位不合；除非 clarification 另有理由，不建議 |
| C. 留在 `features/app-shell/` 讓 `features/admin` import | 違反 F1「`features/` 之間不互相 import」                                                                                                                                                              | —                                                                                                                                         | 不可行                                                                                                              |

補充兩點，供 clarification 參考：

- `ShellNotice` 與 `ToastEntry`（`toast-store.ts` 的 `ToastRequest` 加 `key`）形狀相同。是否也收斂，超出 #998 列的三份，列為 clarification 可順帶決定的小項；暫採「只動三份已列的，不擴大」。
- 若採 A，中性型別的名稱暫定 `ToastNotice`（匯出自 `components/ui/toast.tsx`），`AdminNotice` 與 `ToastRequest` 改為它的別名或延伸、`ShellNotice` 改為 `ToastNotice & { key: number }`。名稱與延伸方式留給 `ui-design.md` 與 `tasks.md`。

### 待決 6：重構一的測試與 specs 來源寫法

依 clarification 待決第 6 條，暫採「specs 的 Scenario 來源引用 backend-agent-rules B13，不引規格編號」。查證結果與測試要點見上節「測試要點」。

### 待決 1、2、4、5：不影響後端設計

- 待決 1、2（視窗回焦重讀）：只涉及前端 `features/admin` 的 query 設定，後端沒有端點或快取行為要改。
- 待決 4：見待決 3 的分析，集合一致。
- 待決 5（B13 是否加正例）：若維護者要在 B13 的正例補寫「稽核寫入傳同一次 `now`」，那是 `docs/development/rules/backend-agent-rules.mdx` 的文件異動，不影響本設計。
