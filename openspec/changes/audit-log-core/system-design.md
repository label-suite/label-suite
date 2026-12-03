# System Design

本 change 對應 Issue #757：在 `backend/app/core/` 加平台共用的稽核紀錄 `audit_events` 的 model、設定登錄與寫入函式，以及建表與只新增保護的 Alembic migration。**本 change 沒有任何 HTTP 端點**，也沒有業務模組的程式；呼叫端（#728 的 `account`、#729 的 `admin`、#768 的 `task`）在各自的 change 接上。依據見 `system-analysis.md` §需求依據，技術面主要是 ADR-003 D4、D13，ADR-008 D6、D7，backend-agent-rules B4、B6、B7、B8、B13，security-agent-rules S9。

## 分層與類別

### 元件清單

| 元件                                                                                    | 位置                                      | 新增／沿用 | 職責                                                                                     |
| :-------------------------------------------------------------------------------------- | :---------------------------------------- | :--------- | :--------------------------------------------------------------------------------------- |
| `AuditEvent`                                                                            | `app/core/audit.py`                       | 新增       | `audit_events` 的 ORM model；只畫屬性，欄位以字典為準                                    |
| `AuditRecorder`                                                                         | `app/core/audit.py`                       | 新增       | 唯一的寫入入口：查登錄、驗證、算差異、`session.add`；不 flush、不 commit                 |
| `AuditEntry`、`AuditActor`、`AuditValue`                                                | `app/core/audit.py`                       | 新增       | 呼叫端交給寫入函式的值物件（frozen dataclass）與摘要值的型別別名                         |
| `AuditEntryError`                                                                       | `app/core/audit.py`                       | 新增       | 呼叫端程式錯誤；`reason` 為固定代碼，訊息不含任何值                                      |
| `AuditActionSpec`、`AuditFieldSpec`、`AuditRegistry`、`AUDIT_ACTIONS`、`AUDIT_REGISTRY` | `app/core/audit_registry.py`              | 新增       | 動作的設定登錄（Hard Rule 5、ADR-008 D6）；唯讀，新增動作只加一筆                        |
| `Base`、`NAMING_CONVENTION`、`UtcDateTime`                                              | `app/core/db.py`                          | **沿用**   | model 基底、約束命名、UTC 時間欄                                                         |
| `Clock`、`utc_now`                                                                      | `app/core/clock.py`                       | **沿用**   | `occurred_at` 的時間來源（B13），以建構子注入                                            |
| `current_correlation_id`                                                                | `app/core/envelope.py`                    | **沿用**   | `request_id` 的來源；請求外（worker）回 `None`                                           |
| `SYSTEM_ROLES`、`TASK_ROLES`                                                            | `app/core/permissions.py`                 | **沿用**   | `AuditActor.user` 可接受的角色值                                                         |
| `UnhandledExceptionMiddleware`                                                          | `app/core/middleware.py`                  | **沿用**   | `AuditEntryError` 與 commit 失敗的例外最後變成 `500 INTERNAL_ERROR`                      |
| `get_db`、`WorkerDatabase`                                                              | `app/core/db.py`、`app/core/worker_db.py` | **沿用**   | 呼叫端的 session 與例外時的 rollback；寫入函式不自己開 session                           |
| `alembic/env.py`、`tests/support/db_comments.py`                                        | 既有                                      | 修改       | 另外 import `app.core.audit`，讓 `audit_events` 進 `Base.metadata`（ADR-003 D13 的後果） |

**先搜尋再新增（R1）**：在 `backend/app` 與 `backend/tests` 搜尋 `audit`（不分大小寫）沒有任何既有程式；搜過 `backend-modules.mdx` §`core/` 各模組 的整張表，沒有可擴充的稽核元件。設定登錄沿用 `app/core/permissions.py`（`PERMISSION_REGISTRY`）與 `app/core/notification_events.py`（`NOTIFICATION_EVENTS`）的同一種寫法：只有資料的唯讀 tuple，加一筆就是新增一種，讀它的程式不改。`json`、`JSON` 欄位、`bigint` 主鍵與資料庫觸發器在既有 migration 與 model 都沒有先例（搜過 `alembic/versions/` 與 `app/`），本 change 是第一處。

### 跨模組取用

- 本 change 只在 `app/core/`，**不 import 任何業務模組**；契約 `Core does not depend on modules` 照擋。`AuditEvent.actor_user_id` 對 `users.id` 的 FK 以字串 `ForeignKey("users.id", ondelete="RESTRICT")` 宣告，不 import `account` 的 model。
- 呼叫端依 ADR-003 D13 直接 `from app.core.audit import AuditRecorder, AuditEntry, AuditActor`，**不需要任何 `ignore_imports`**；稽核不走 D12 的 service 對 service。
- 權限檢查不在本元件：呼叫端在 router 掛 `require_permission`（ADR-004 D6）通過之後，service 才會走到寫稽核。

### Class Diagram

```mermaid
classDiagram
  direction LR
  class CallerService {
    <<呼叫端 service：account／admin／task>>
    -_session AsyncSession
    -_audit AuditRecorder
    +some_change(...) Result
  }
  class AuditRecorder {
    <<core.audit 新增>>
    -_registry AuditRegistry
    -_clock Clock
    +__init__(registry AuditRegistry = AUDIT_REGISTRY, clock Clock = utc_now)
    +record(session AsyncSession | Session, entry AuditEntry) AuditEvent | None
    -_validate(spec AuditActionSpec, entry AuditEntry) None
    -_summary(spec AuditActionSpec, entry AuditEntry) dict | None
  }
  class AuditEntry {
    <<core.audit 新增：frozen dataclass>>
    +action str
    +target_type str
    +target_id str
    +actor AuditActor
    +task_id UUID | None
    +before Mapping~str, AuditValue~
    +after Mapping~str, AuditValue~
    +details Mapping~str, AuditValue~
  }
  class AuditActor {
    <<core.audit 新增：frozen dataclass>>
    +user_id UUID | None
    +role str
    +user(user_id UUID, role str)$ AuditActor
    +system()$ AuditActor
  }
  class AuditEntryError {
    <<core.audit 新增：ValueError>>
    +reason str
    +action str
    +field str | None
  }
  class AuditRegistry {
    <<core.audit_registry 新增>>
    -_specs Mapping~str, AuditActionSpec~
    +__init__(specs tuple~AuditActionSpec~)
    +get(action str) AuditActionSpec
  }
  class AuditActionSpec {
    <<core.audit_registry 新增：frozen dataclass>>
    +action str
    +target_type str
    +kind AuditKind
    +task_scope TaskScope
    +fields tuple~AuditFieldSpec~
  }
  class AuditFieldSpec {
    <<core.audit_registry 新增：frozen dataclass>>
    +name str
    +pii bool
    +max_length int
    +allowed_values frozenset~str~ | None
  }
  class AuditEvent {
    <<model：audit_events，core.audit 新增>>
    +id int
    +actor_user_id UUID | None
    +actor_role str
    +action str
    +task_id UUID | None
    +target_type str
    +target_id str
    +payload_summary dict
    +request_id str | None
    +occurred_at datetime
  }
  class Base {
    <<core.db 沿用>>
  }
  class Clock {
    <<core.clock 沿用>>
  }
  class current_correlation_id {
    <<core.envelope 沿用>>
  }
  CallerService --> AuditRecorder : record()
  CallerService ..> AuditEntry : 建立
  AuditRecorder --> AuditRegistry : get()
  AuditRecorder --> Clock
  AuditRecorder ..> current_correlation_id
  AuditRecorder ..> AuditEvent : session.add
  AuditRecorder ..> AuditEntryError : raises
  AuditEntry --> AuditActor
  AuditRegistry --> AuditActionSpec
  AuditActionSpec --> AuditFieldSpec
  AuditEvent --|> Base
```

分層對應：本元件屬於共用層，沒有 Router 與 Repository。呼叫端仍是 Router → Service →（自己的 Repository 改業務資料；`AuditRecorder` 加稽核列）；Router 不呼叫 `AuditRecorder`，因為「值有沒有變」與交易都在 service（B1、B4）。`AuditRecorder` 只做 `session.add`，不經 repository 的理由：它本身就是共用層唯一的寫入點，再包一層 repository 只會多一個轉手（R4 不做過度抽象）。

### 寫入規則（`AuditRecorder.record` 依序判斷）

| #   | 判斷                                                                                                                                                                         | 不通過時 `AuditEntryError.reason` |
| :-- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------- |
| 1   | `action` 在登錄                                                                                                                                                              | `unregistered_action`             |
| 2   | `target_type` 等於登錄值；`target_id` 為 1～64 字元                                                                                                                          | `target_mismatch`                 |
| 3   | `actor`：`user` 的角色在 `SYSTEM_ROLES ∪ TASK_ROLES`；`system()` 角色為 `system`、`user_id` 為 `None`                                                                        | `invalid_actor`                   |
| 4   | `task_scope`：`required` 時 `task_id` 必填、`forbidden` 時必為 `None`                                                                                                        | `task_scope`                      |
| 5   | `kind`：`change` 時 `before` 或 `after` 至少一邊非空；`event` 時兩者都要空                                                                                                   | `kind_mismatch`                   |
| 6   | `before`、`after`、`details` 的每個鍵都在登錄的 `fields`                                                                                                                     | `unknown_field`                   |
| 7   | 值的型別只允許字串、整數、有限浮點數、布林、`None` 與由它們組成的 list／dict（dict 的鍵為字串）；字串不超過該欄 `max_length`（預設 256）；有 `allowed_values` 的欄只收列舉值 | `invalid_value`                   |
| 8   | `change` 動作：只留 `before.get(k) != after.get(k)` 的欄位；**沒有任何欄位不同就回 `None`、不寫**                                                                            | —（不是錯誤）                     |
| 9   | `{"changes": {k: {"from": …, "to": …}}, "details": {…}}` 以 `json.dumps(sort_keys=True)` 序列化後不超過 `MAX_PAYLOAD_BYTES`（16384）                                         | `payload_too_large`               |
| 10  | 建 `AuditEvent`（`occurred_at = clock()`、`request_id = current_correlation_id()`）並 `session.add`                                                                          | —                                 |

登錄本身在 `AuditRegistry.__init__` 驗證（import 時就失敗）：動作名重複、欄位名重複、欄位名含 `FORBIDDEN_FIELD_FRAGMENTS`（`password`、`token`、`secret`、`credential`、`link`、`url`、`cookie`、`hash`、`answer`、`gold`、`ground_truth`）、`max_length` 不在 1～1024。這是 Hard Rule 6、8 在寫入端的守門；值本身是不是答案無法由共用層判斷，由各動作的欄位清單（經審查的一筆登錄）保證不會有答案欄位。

`AUDIT_ACTIONS` 在本 change **是空的**：第一批動作與它們的欄位清單由呼叫端的 change 登錄（#728 的六種帳號異動、#729 的矩陣儲存、#768 的狀態與隔離），因為欄位清單取決於待決問題 1、4、11（見技術待決問題 T1）。本 change 的測試以建構子注入測試用的 `AuditRegistry`。

## 關鍵情境

本 change 沒有規格頁的驗收列，Scenario 名稱是本 change 的 spec delta 要用的名稱（`planner` 寫 `specs/` 時沿用）；來源為 ADR-008 D6、D7，backend-agent-rules B4、B8，security-agent-rules S9，以及 06-01-S53、06-02-S48／S57／S60、03-03-S196、S260 這幾條呼叫端驗收列背後的共用規則。沒有端點，所以參與者從「呼叫端 service」起；呼叫端的 Client、認證依賴與 Router 屬於各呼叫端的 change，圖上以一個 `Caller` 代表到 service 為止的那一段。

### Scenario: 真的有變更時與業務異動在同一個交易寫入恰好一筆紀錄

```mermaid
sequenceDiagram
  participant Caller as 呼叫端（Router 已通過 require_permission）
  participant Svc as 呼叫端 Service
  participant Repo as 呼叫端 Repository
  participant Rec as AuditRecorder
  participant Reg as AuditRegistry
  participant DB as Session／DB
  Caller->>Svc: 執行變更（principal、輸入）
  Svc->>Repo: 鎖列讀出目前值（或比對版本）
  Repo->>DB: SELECT … FOR UPDATE／版本 CAS
  DB-->>Repo: 目前值
  Svc->>Svc: 算出新值，before／after 只放登錄欄位
  Svc->>Repo: 寫入業務資料
  Repo->>DB: UPDATE（同一個 session，未 commit）
  Svc->>Rec: record(session, AuditEntry(action, target, actor=AuditActor.user(...), before, after))
  Rec->>Reg: get(action)
  Reg-->>Rec: AuditActionSpec
  Rec->>Rec: 驗證、只留真的變了的欄位、檢查大小
  Rec->>DB: session.add(AuditEvent)（不 flush）
  Rec-->>Svc: AuditEvent
  Svc->>DB: commit()
  DB-->>Svc: 業務異動與一列 audit_events 一起生效
  Svc-->>Caller: 結果（回應由呼叫端 Router 組）
```

### Scenario: 值沒有真的變時不寫紀錄

```mermaid
sequenceDiagram
  participant Caller as 呼叫端（Router 已通過授權）
  participant Svc as 呼叫端 Service
  participant Rec as AuditRecorder
  participant Reg as AuditRegistry
  participant DB as Session／DB
  Caller->>Svc: 送出與目前相同的值（含重送）
  Svc->>Rec: record(session, AuditEntry(kind=change 的動作, before=after))
  Rec->>Reg: get(action)
  Reg-->>Rec: AuditActionSpec（kind=change）
  Rec->>Rec: 逐欄比較，沒有任何欄位不同
  Rec-->>Svc: None（沒有 session.add）
  opt 呼叫端另有業務寫入
    Svc->>DB: commit()
  end
  Svc-->>Caller: 結果（不多一筆紀錄）
```

呼叫端也可以在自己判斷「沒變」時根本不呼叫；`record` 的這一關是共用保證，讓漏判的呼叫端也不會多寫（03-03-S196、06-02-S48／S60）。

### Scenario: 稽核紀錄寫不進去時業務異動一併失敗

```mermaid
sequenceDiagram
  participant Caller as 呼叫端（Router）
  participant Svc as 呼叫端 Service
  participant Rec as AuditRecorder
  participant DB as Session／DB
  participant Get as get_db
  participant MW as UnhandledExceptionMiddleware
  Caller->>Svc: 執行變更
  Svc->>DB: 寫入業務資料（未 commit）
  Svc->>Rec: record(session, entry)
  Rec->>DB: session.add(AuditEvent)
  Rec-->>Svc: AuditEvent
  Svc->>DB: commit()
  alt INSERT audit_events 失敗（CHECK、FK、資料庫故障）
    DB-->>Svc: IntegrityError／DBAPIError
    Svc-->>Get: 原樣往外拋（service 不吞）
    Get->>DB: rollback()：業務資料與紀錄都沒寫入
    Get-->>MW: 例外
    MW-->>Caller: 500 INTERNAL_ERROR 外層（不含內部識別碼）
  end
```

06-01-S53、06-02-S57 的「紀錄沒留下則異動一併失敗」靠的是「同一個 session、同一次 commit」，不是寫入函式自己的錯誤處理。B4 例外（失敗也要留痕、走獨立交易）目前沒有規格要求，本設計不提供獨立交易的寫法。

### Scenario: 未登錄的動作或摘要欄位被拒絕

```mermaid
sequenceDiagram
  participant Caller as 呼叫端（Router）
  participant Svc as 呼叫端 Service
  participant Rec as AuditRecorder
  participant Reg as AuditRegistry
  participant DB as Session／DB
  participant MW as UnhandledExceptionMiddleware
  Caller->>Svc: 執行變更
  Svc->>DB: 寫入業務資料（未 commit）
  Svc->>Rec: record(session, entry)
  Rec->>Reg: get(action)
  alt 動作未登錄
    Reg-->>Rec: 找不到
    Rec-->>Svc: AuditEntryError(reason=unregistered_action)
  else 欄位不在登錄、值型別或長度不合、列舉外的值、操作者或任務範圍不符、摘要過大
    Reg-->>Rec: AuditActionSpec
    Rec-->>Svc: AuditEntryError(reason=…)，訊息只含動作名與欄位名
  end
  Svc-->>MW: 不 commit，原樣往外拋（get_db rollback 業務資料）
  MW-->>Caller: 500 INTERNAL_ERROR
```

這一條同時是 03-03-S260、06-01-S52／S54 的共用守門：密碼、連結、答案這類欄位名在登錄時就進不來；登錄外的欄位在寫入時被拒，業務異動也不成立。

### Scenario: 系統自動發起的變更以系統身分記錄

```mermaid
sequenceDiagram
  participant Task as Celery task（worker）
  participant Svc as 呼叫端 Service（同步 Session）
  participant Rec as AuditRecorder
  participant DB as worker Session／DB
  Task->>Svc: 自動推進（例：試標中 → 等待 IAA 確認）
  Svc->>DB: 鎖列、寫入狀態（未 commit）
  Svc->>Rec: record(session, AuditEntry(actor=AuditActor.system(), task_id, before, after, details={reason_code}))
  Rec->>Rec: 驗證；request_id = None（請求外）
  Rec->>DB: session.add(AuditEvent(actor_user_id=None, actor_role="system"))
  Rec-->>Svc: AuditEvent
  Svc->>DB: commit()
  DB-->>Svc: 狀態與紀錄一起生效
  Svc-->>Task: 完成
```

worker 的同步 `Session` 與 API 的 `AsyncSession` 都只用到 `add`，同一個 `record` 兩邊通用；本 change 沒有 worker 呼叫端，以測試證明同步 `Session` 也寫得進去。

### Scenario: 寫入後的紀錄無法修改或刪除

```mermaid
sequenceDiagram
  participant Any as 任何程式碼
  participant DB as SQLite／PostgreSQL
  participant Trg as audit_events 觸發器
  Any->>DB: UPDATE audit_events …／ORM 改屬性後 flush
  DB->>Trg: BEFORE UPDATE
  Trg-->>DB: RAISE（append-only）
  DB-->>Any: IntegrityError，交易 rollback
  Any->>DB: DELETE FROM audit_events …／session.delete(event)
  DB->>Trg: BEFORE DELETE
  Trg-->>DB: RAISE（append-only）
  DB-->>Any: IntegrityError，交易 rollback
  opt PostgreSQL
    Any->>DB: TRUNCATE audit_events
    DB->>Trg: BEFORE TRUNCATE（statement 層級）
    Trg-->>DB: RAISE
    DB-->>Any: IntegrityError
  end
```

### 狀態

`audit_events` 的一列沒有狀態轉換（建立後不變），不需要 `stateDiagram-v2`。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`

| 節                                     | 異動     | 摘要                                                                                                                               |
| :------------------------------------- | :------- | :--------------------------------------------------------------------------------------------------------------------------------- |
| §預定模組與資料表歸屬                  | 修改     | `app/core/` 那一列由「未實作」改為指向 §稽核紀錄                                                                                   |
| §後端基礎建設 › 目錄                   | 修改     | `alembic/env.py` 另外載入 `app.core.audit`；`versions/` 加上 `audit_events` 與只新增觸發器                                         |
| §後端基礎建設 › `core/` 各模組         | 新增兩列 | `audit.py`、`audit_registry.py` 的職責、允許的 core 內 import 與主要介面                                                           |
| §後端基礎建設 › 稽核紀錄               | 新增一節 | 呼叫方式、登錄、變更與事件、摘要形狀與上限、操作者、請求與時間、只新增、錯誤分類、讀取方式、model 載入；Class 圖與主要 Sequence 圖 |
| §後端基礎建設 › 新增業務模組的檢查清單 | 新增一項 | 要留稽核紀錄時加登錄、在同一個交易呼叫 `AuditRecorder.record`                                                                      |
| §決策紀錄                              | 新增一列 | 2026-12-04，來源 #757                                                                                                              |

## 資料模型異動

- 字典：`docs/diagrams/architecture/data-table-dictionary.mdx`（§三 `audit_events`、§`admin` 組的關聯與限制、§決策紀錄）
- ER：`docs/diagrams/architecture/database-schema.er.json`（`audit_events` 的欄位說明、型別與表說明）
- `pnpm check:er`：已通過（字典、ER、已落地 revision 一致）。表數、欄數、單欄 FK 數都不變；`audit_events` 仍未標「已落地」，由 `dba` 在 migration 落地後加 `**已落地**` 那一行並更新已落地張數

| 表             | 異動                                                            | 欄位／索引                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | 波及的表（依字典 FK 與被參照）                                                                                                                                    | Alembic migration 可逆                                                                                                                                                                                               | SQLite 與 PostgreSQL 的差異                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| :------------- | :-------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `audit_events` | 新建（字典既有的候選表落地；規劃校正見字典決策紀錄 2026-12-04） | 十欄照字典；`actor_role`、`action`、`target_type`、`target_id`、`request_id` 定長度（32／64）；CHECK `ck_audit_events_actor_matches_role`：`(actor_user_id IS NULL AND actor_role = 'system') OR (actor_user_id IS NOT NULL AND actor_role <> 'system')`；索引 `ix_audit_events_target_type (target_type, target_id, occurred_at)`、`ix_audit_events_task_id (task_id, occurred_at)`、`ix_audit_events_occurred_at`；FK `fk_audit_events_actor_user_id_users` → `users.id` RESTRICT；**`task_id` 本次不加 FK**（`task` 表不存在） | 參照 `users`（RESTRICT；`users` 沒有刪除路徑，匿名化是就地改寫同一列，不受影響）；之後參照 `task`（由建 `task` 表的 change 加 FK）。沒有任何表參照 `audit_events` | 可逆：`down` 先刪觸發器（與 PostgreSQL 的觸發器函式）再 `DROP TABLE`，精確還原 `up`。**`down` 會連同所有稽核列一起刪掉**，所以只用在開發與測試；正式環境不得 downgrade 越過這個 revision（寫進 migration docstring） | **主鍵**：PostgreSQL `BIGINT` 自動遞增（`BIGSERIAL`）；SQLite 用 `BigInteger().with_variant(Integer, "sqlite")`，只有 `INTEGER PRIMARY KEY` 是 rowid 別名才會自動遞增。**JSON**：`sa.JSON`，PostgreSQL 為 `json`（保留鍵順序與原文，不用 `jsonb`，本表不查 JSON 內容），SQLite 為 `TEXT`；不建 JSON 索引。**時間**：`UtcDateTime`，PostgreSQL `timestamptz`，SQLite 存不帶時區的 UTC 文字、讀回補 UTC。**觸發器**（B5 例外 (2)，以 `op.execute` 寫 DDL 並在 docstring 說明）：PostgreSQL 一個 plpgsql 函式 `audit_events_reject_change()` 以 `RAISE EXCEPTION … USING ERRCODE = 'restrict_violation'`，掛 `BEFORE UPDATE OR DELETE FOR EACH ROW` 與 `BEFORE TRUNCATE FOR EACH STATEMENT`；SQLite 兩個 `BEFORE UPDATE`／`BEFORE DELETE` 觸發器 `SELECT RAISE(ABORT, 'audit_events is append-only')`，沒有 TRUNCATE。兩邊都在 SQLAlchemy 成為 `IntegrityError`。**CHECK**：兩邊都支援；文字要與 model 逐字相同（加進 `tests/unit/test_check_constraints_match_migrations.py`）。**並發**：只 insert，不與其他寫入搶同一列；SQLite 整庫一次一個寫者（既有的 busy timeout 5 秒） |

其他要一起改的地方（不是 schema，但不改會漏）：

- `alembic/env.py`：`import_module_models()` 之外另 import `app.core.audit`；`tests/support/db_comments.py` 的 `load_all_models()` 照做，`model_modules_on_disk()` 的「每個 models 模組都有 mapper」檢查要涵蓋 `app.core.audit`，`LANDED_TABLES` 加 `audit_events`。
- 每張表與每個欄位都要有英文 `comment`（B7 表與欄位說明的覆蓋）。
- `compare_metadata` 的 drift 測試看不到觸發器，觸發器由下面的雙資料庫整合測試驗。
- 之後任何要用 batch mode 重建 `audit_events` 的 migration（例如 SQLite 上加 `task_id` 的 FK）：SQLite 重建表時觸發器會消失，那個 migration 必須重新建立兩個觸發器；PostgreSQL 的 `ALTER TABLE ADD CONSTRAINT` 不重建表、觸發器保留。這條已寫進字典 §`admin` 組的關聯與限制。

### B7 兩層都要有的測試

| 行為                                                                                    | 為什麼兩層都要                                           |
| :-------------------------------------------------------------------------------------- | :------------------------------------------------------- |
| 寫入後讀回：`id` 自動遞增、`payload_summary` 原樣讀回、`occurred_at` 為帶時區的 UTC     | 主鍵型別、JSON、時區三種差異                             |
| `UPDATE`、`DELETE`（ORM 與 Core 兩種寫法）都被拒並 rollback；PostgreSQL 另測 `TRUNCATE` | 觸發器兩邊各自實作                                       |
| CHECK：`actor_user_id` 為空但角色不是 `system`、不為空但角色是 `system` 都被拒          | 約束                                                     |
| FK：`actor_user_id` 指向不存在的帳號被拒                                                | 外鍵（SQLite 靠 `PRAGMA foreign_keys=ON`）               |
| 業務寫入與稽核同一個 session、稽核 INSERT 失敗時兩者都不在                              | 交易行為                                                 |
| `upgrade → downgrade → upgrade`                                                         | migration 行為（既有 `test_migrations.py` 兩層各跑一次） |
| 同步 `Session`（worker）寫入一筆                                                        | worker 的 sync driver 與 API 的 async driver 不同        |

純邏輯（登錄驗證、差異計算、值的型別與大小、錯誤代碼）只跑單元測試，不需要資料庫。

## 給使用者的介面說明

這裡的「使用者」是呼叫 `app.core.audit` 的業務 service 開發者。

| 項目                           | 說明                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| :----------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **例外的分類**                 | **`AuditEntryError` 一律是伺服器故障（呼叫端的程式錯誤），不是使用者可修正的拒絕**：未登錄的動作、對象種類不符、欄位不在登錄、值型別／長度／列舉不合、操作者或任務範圍不符、摘要過大，都代表呼叫端程式或登錄寫錯了。它繼承 `ValueError`、**不繼承 `AppError`**，呼叫端 MUST NOT 接住後轉成 4xx；讓它往外拋，由 `UnhandledExceptionMiddleware` 回 `500 INTERNAL_ERROR`，訊息只含 `reason`、動作名與欄位名，不含任何值，可安全進 log。使用者輸入若可能造成上述錯誤（例如超長字串），呼叫端要先在自己的 request schema 擋成 `422`（Hard Rule 9），不能依賴寫入函式替使用者把關。**登錄錯誤**（名稱重複、禁止的欄位名、`max_length` 越界）在 `AuditRegistry` 建構時丟 `ValueError`，也就是 import 時就失敗，屬於部署前會被單元測試擋下的程式錯誤。**資料庫端的失敗**（CHECK、FK、觸發器、連線）不會在 `record` 發生，而是在呼叫端 `flush`／`commit` 時以 SQLAlchemy 的 `IntegrityError`／`DBAPIError` 出現，同樣是伺服器故障。本元件不接受 callback 或自訂驗證器，沒有「呼叫端傳入的函式丟出例外」這一類                                                                                                                      |
| **同步或 async**               | `AuditRecorder.record` 是**同步函式、不做任何 I/O**：只查記憶體裡的登錄、驗證、建物件並 `session.add`，不 flush、不 commit、不 await。API 的 `AsyncSession` 與 worker 的同步 `Session` 都能傳入（兩者的 `add` 都是同步方法），在 event loop 裡呼叫不會阻塞。真正的 INSERT 在呼叫端 `await session.commit()`（或 worker 的 `session.commit()`）時才送出                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| **失敗後誰重試或清理**         | **寫入函式不重試、不清理**：`AuditEntryError` 發生時還沒有 `add` 任何東西；commit 失敗時由呼叫端讓例外往外拋，`get_db`（API）或 `worker_session`（worker）負責 rollback，業務資料與稽核列一起消失，不留半套。重試是整個業務操作的事：API 由使用者重送；worker 依該 task 既有的重試或隔天重跑規則。重送時若值已經是新值，`change` 動作會因「沒有變」而不寫第二筆。**恰好一筆要靠呼叫端在交易內鎖住或比對版本**（例：`SELECT … FOR UPDATE`、06-02 的矩陣版本 CAS），否則兩個並發請求都會看到「有變」；寫入函式無法替呼叫端判斷並發                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| **生命週期與可跨越的執行邊界** | `AuditRecorder` 只持有唯讀的登錄與時鐘，沒有可變狀態，可在一個行程內共用一個實例（各 service 的建構子以 keyword-only `audit: AuditRecorder` 接收，預設 `AuditRecorder()`），跨 event loop、執行緒與 fork 都安全；不必在 lifespan 建立或關閉。`AuditEntry`、`AuditActor`、登錄的 spec 都是 frozen dataclass，可跨執行緒傳遞，但**不跨行程序列化**：Celery task 的參數不要帶 `AuditEntry`，在 worker 端重新建。`record` 回傳的 `AuditEvent` 屬於呼叫端那個 session，生命週期跟著 session；commit 之後 `id` 才有值（`expire_on_commit=False`，commit 後仍可讀），**任何對它屬性的修改在下一次 flush 會被觸發器拒絕**，呼叫端只能讀不能改。`request_id` 在 `record` 被呼叫的那一刻從 correlation id 的 contextvar 讀出，所以要在請求的 context 內呼叫（API 的 service 天然如此）                                                                                                                                                                                                                                                                                                                                              |
| **下一個已知呼叫者怎麼呼叫**   | **#728 06-01 使用者管理（`account` 模組）**：先在 `AUDIT_ACTIONS` 登錄六個動作（名稱由 #728 定，例如 `user.created`、`user.updated`、`user.deactivated`、`user.activated`、`user.role_changed` 為 `change`，`user.password_link_resent` 為 `event`，`target_type="user"`、`task_scope="forbidden"`；Email 與姓名欄是否可登錄、是否標 `pii=True` 依待決 T1）。service 裡：鎖住帳號列 → 改欄位 → `self._audit.record(self._session, AuditEntry(action="user.deactivated", target_type="user", target_id=str(user.id), actor=AuditActor.user(principal.user_id, principal.role), before={"is_active": True}, after={"is_active": False}))` → `await self._session.commit()`；重發設定密碼信是 `event`，`details` 不得含連結。**#729 06-02**：`admin.permission_matrix.updated` 一類的 `change`，`before`／`after` 放版本號與改動的格（伺服器算出的差異），與矩陣 CAS 在同一個交易。**#768 03-03**：狀態與隔離的 `change`，`task_scope="required"`，原因碼以 `allowed_values` 列舉；系統自動推進用 `AuditActor.system()`，在 worker 以同步 `Session` 呼叫。讀紀錄的端點由各呼叫端在自己的 repository 查 `AuditEvent`（見 T9） |

## 權限檢查點

- **本元件不做授權**：它沒有端點，也不判斷誰可以做哪個動作。授權四段（S3）在呼叫端的 router 以 `get_current_principal`、`require_permission` 完成，業務附加條件在呼叫端 service；寫稽核是授權通過、業務變更成立之後的一步。本 change 沒有擴大任何角色的權限，不涉及 PRD §權限矩陣。
- **操作者身分只來自驗證完成的 session（S1）**：`AuditActor.user` 的 `user_id` 與 `role` 由呼叫端從 `Principal`（資料庫當下的角色）帶入，不讀 JWT 的 `role` claim。
- **誰讀得到紀錄**不在本 change：06-01、06-02 的讀取由 #728、#729 依 PRD「06 使用者管理」「06 角色設定」只給系統管理員；03-03 兩份紀錄的讀者未定（system-analysis 待決 10），由 #768 處理。讀取端回應必須用 allowlist schema，不回 raw `AuditEvent`，`actor_user_id` 等內部識別碼依 A 系列規則轉成對外的值。
- **測試集答案不外露（Hard Rule 6）在寫入端成立的方式**：(1) 摘要只收登錄列出的欄位，每一筆登錄經審查；(2) 名稱含 `answer`、`gold`、`ground_truth`、`password`、`token`、`link`、`url` 等片段的欄位在登錄時就被拒絕；(3) 字串長度上限與列舉值讓「未受控的理由文字」與原始標記內容寫不進來（03-03 §資料隔離 第 12 條）；(4) 整份摘要有大小上限。因此 `audit_events` 裡不會有標準答案，任何讀取端（包括之後標記員可能看到的地方）都不會經由稽核紀錄拿到答案。共用層無法判斷一個值的「內容」是不是答案，所以第 (1) 點的審查仍是必要的人工關卡。
- **個資**：登錄的 `pii` 標記讓之後的保留工作知道過了最短保留期要墓碑化哪些欄（B8、S9）；本 change 不做墓碑化（T2）。log 不寫摘要內容，`AuditEntryError` 訊息不帶值。

## 技術待決問題

承接 `system-analysis.md` 的待決問題。屬於需求的題目不由 `sd` 決定，下表列出選項與建議；**本設計已照建議寫，且標出換成其他選項時要改哪裡**，讓 clarification 拍板後不必重畫。

| #   | 對應 SA | 問題                                              | 選項                                                                                                                                                                                                                                                 | 建議                                                                                                                                                                                                                                                                              | 選其他選項時的影響                                                                                                       |
| :-- | :------ | :------------------------------------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------- |
| T1  | 1       | 摘要能不能存 Email 與姓名的原值                   | A 能，存原值並標 `pii=True`，保留期後墓碑化；B 不能，只存遮罩或雜湊；C 只存「這欄改了」不存值                                                                                                                                                        | **A**：06-01-S51／S54 要看得到改前改後；規格優先於 ADR。需由維護者同時裁定 ADR-008 D6「只放去識別化內容」與字典「不得含原始聯絡資料」要改寫成「個資欄位標記、過保留期墓碑化」                                                                                                     | 寫入函式不用改：差別只在 #728 的登錄（欄位要不要列、`pii` 標記）；選 B／C 時 06-01 規格要走 `spec-writing`，字典那句維持 |
| T2  | 2       | 「過了保留期只清個資」的每日工作是否屬於本 change | A 不屬於，本 change 只做寫入與 `pii` 標記；B 屬於，本 change 加每日工作                                                                                                                                                                              | **A**：`architecture.mdx` 要求任何清除機制另經審核，daily-scheduler 的分析也寫保留工作屬後續 change；規格也沒有清除的業務流程、保留上限未定                                                                                                                                       | 選 B 時要先用 `spec-writing` 補流程與期限，本 change 加一支 `DAILY_JOBS`（B9 冪等、分批、300 秒），並且必須先解 T3       |
| T3  | 3       | 只新增與墓碑化同時成立時，資料庫保護怎麼留路      | A 本 change 觸發器無條件拒絕 `UPDATE`／`DELETE`，墓碑化的 change 以新 migration 把 `UPDATE` 觸發器收窄成「只允許把 `pii` 欄位改成墓碑值」；B 本 change 就做可收窄的觸發器（例如只允許 `payload_summary` 被改、其他欄不動）；C 墓碑化時暫時停用觸發器 | **A**：現在沒有墓碑化的呼叫端，提前開一條修改路徑等於現在就削弱保護；之後收窄是加一個 migration，不改既有 revision。**C 不建議**（停用期間任何程式都能改）                                                                                                                        | 選 B 時本 change 的觸發器條件變複雜，兩層各要多一組測試                                                                  |
| T4  | 4       | 06-01 一次儲存同時改姓名與角色，寫一筆還是兩筆    | A 依操作類型拆成兩筆（同一個交易兩次 `record`）；B 一筆「編輯」，差異含角色                                                                                                                                                                          | 交維護者；**寫入函式兩種都支援**（一次呼叫寫一筆，呼叫端可在同一交易呼叫多次）。傾向 A，與 06-01-S51 把編輯與改角色當兩次操作一致                                                                                                                                                 | 只影響 #728                                                                                                              |
| T5  | 5       | 06-01 儲存但沒改任何欄位時要不要留「編輯」紀錄    | A 不留（`change` 動作，寫入函式強制）；B 留（把該動作登錄成 `event`）                                                                                                                                                                                | **A**：與 06-02、03-03 一致，Issue #757 也寫成共用規則                                                                                                                                                                                                                            | 選 B 只改 #728 的登錄 `kind`                                                                                             |
| T6  | 6       | `task_id` 現在要不要 FK 到 `task`                 | A 現在只有欄位與索引，建 `task` 表的 change 加 FK（RESTRICT）；B 永遠不加 FK                                                                                                                                                                         | **A**（字典已照寫）。附帶風險：RESTRICT 會擋 PRD「03 刪除草稿任務」，若草稿任務可能已有稽核列，建 `task` 表的 change 要決定改 `SET NULL` 或禁止刪除有紀錄的草稿                                                                                                                   | 選 B 時字典的 FK 拿掉，`pnpm check:er` 單欄 FK 數減一                                                                    |
| T7  | 7       | 部署者初始化 Seeder 管理員要不要留紀錄            | A 不留，與初始矩陣不寫稽核一致；B 留，操作者用 `AuditActor.system()`，`details` 標來源                                                                                                                                                               | **A**：初始化是部署步驟、不是平台內的操作，此時沒有系統管理員；規格 06-01-S59～S61 也沒要求                                                                                                                                                                                       | 選 B 時 #728 的 Seeder 指令呼叫 `record`（它已有自己的 session），寫入函式不用改；不需要新增「部署者」角色               |
| T8  | 8       | 要不要預留 `ai_run_id`                            | A 不預留，做 AI 輔助的 change 再加可空欄位；B 現在加                                                                                                                                                                                                 | **A**：PRD 本期不做 AI 輔助、`ai_runs` 不存在；之後加可空欄位在兩層都是不重建表的 `ADD COLUMN`，觸發器不受影響                                                                                                                                                                    | 選 B 要先決定 FK 與 `ai_runs` 的歸屬（`backend-modules.mdx` §待決 第 2 列），本 change 會被卡住                          |
| T9  | 9       | 共用的讀取方式屬不屬於本 change                   | A 不屬於：各呼叫端在自己的 repository 查 `AuditEvent`，本 change 只建好它們需要的索引；B 本 change 在 `core` 加讀取函式（依對象、依任務、keyset 分頁）                                                                                               | **A**：Issue #757 與 ADR-003 D13 只寫 model 與寫入；讀取的形狀（分頁、遮蔽、顯示名稱）各頁不同，第二個呼叫端出現重複時再上提（R4）。索引 `(target_type, target_id, occurred_at)`、`(task_id, occurred_at)`、`occurred_at` 已涵蓋 06-01 依帳號、06-02 依矩陣、03-03 依任務由新到舊 | 選 B 時 `audit.py` 加 `AuditReader`，並需決定頁大小上限與排序鍵（`occurred_at, id`）                                     |
| T10 | 13      | `actor_role` 記哪一層角色                         | A 記系統角色快照；B 記授權這次操作的生效角色（任務內記任務角色，多角色時記通過矩陣的那一個或作用角色）；C 兩者都記（加欄）                                                                                                                           | 交維護者；**本設計不在資料庫加值域 CHECK**，寫入函式接受系統角色、任務角色與 `system`，A、B 都不必改 schema。傾向 A（定義單純、與 06-01、06-02 的讀者一致），任務內行為需要時把作用角色放 `details`                                                                               | 選 C 要加欄位與 migration，字典與 ER 要再改                                                                              |
| T11 | 11      | 03-03 的原因碼由誰登錄                            | 原因碼是 `AuditFieldSpec.allowed_values` 的列舉，跟著 #768 的動作登錄；清單本身由規格定                                                                                                                                                              | **由 #768 登錄**；規格缺原因碼清單與狀態推進流程，需 `spec-writing` 補，不影響本 change                                                                                                                                                                                           | —                                                                                                                        |
| T12 | 12      | 這份紀錄叫什麼                                    | 程式識別字固定為 `audit_events`／`Audit*`；中文用詞交維護者                                                                                                                                                                                          | spec delta 的中文名稱建議用「稽核紀錄」，描述時註明 06-01 稱「異動紀錄」、06-02 稱「操作紀錄」                                                                                                                                                                                    | 只影響文字                                                                                                               |
| T13 | —       | `AUDIT_ACTIONS` 本 change 要不要先登錄第一批動作  | A 空登錄，各呼叫端 change 自己登錄；B 先登錄 06-01、06-02 的七個動作                                                                                                                                                                                 | **A**：動作名與欄位清單取決於 T1、T4、T5、T11，先登錄等於替呼叫端決定需求                                                                                                                                                                                                         | 選 B 時本 change 要先等 T1、T4 定案                                                                                      |
| T14 | —       | 登錄放 `core` 還是由各模組宣告、組裝點收集        | A 放 `app/core/audit_registry.py`（與 `permissions.py`、`notification_events.py` 同一種寫法）；B 各模組各自宣告，`app.main` 與 `app.worker` 組裝後注入                                                                                               | **A**：已有兩個先例；B 讓每個呼叫端都要從 `app.state` 或 Celery app 取登錄，API 與 worker 兩個組裝點要保持一致，成本高。A 的代價是新增動作要改 `core` 的一個資料檔（不改讀它的程式），與 Hard Rule 5「不改核心程式」的既有解讀一致                                                | 選 B 時 `AuditRecorder` 改成由組裝點建立並注入，`backend-modules.mdx` §稽核紀錄 要改                                     |

**效能**：寫入是一次 INSERT 加三個索引的維護，與業務寫入同一個交易，量級與業務操作次數相同，沒有疑慮。`payload_summary` 上限 16384 位元組；06-02 一次改 62 格的差異約 6 KB，在上限內。表只增不刪、至少保留一年，查詢都走上面三個索引；ADR-008 D6 的重新討論條件（量大到單表查詢無法接受）目前不會觸發。

**交易與 session**：寫入函式不開 session、不 commit，交易邊界完全屬於呼叫端 service（B4）；API 的 `AsyncSession` 與 worker 的同步 `Session` 分離，各自經 `get_db`、`worker_session` 取得，寫入函式兩者都接受但不混用。
