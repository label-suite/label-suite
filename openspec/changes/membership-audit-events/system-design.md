# System Design

本卡（#1310）只在 `task` 模組的兩個既有 service 接上共用稽核：封存任務一筆、成員加入、停用、啟用、移除各一筆。沒有新端點、沒有新表、沒有新畫面、沒有改 `app/core/` 的寫入規則；`app/core/audit_registry.py` 只多五筆登錄（設定資料，Hard Rule 5 的「新增登錄」，不是改 core 程式）。

system-analysis 的十個待決問題已定案，這裡照做、不再列待決：對象是成員資格那一列、帳號識別碼與任務角色放 `details`；五個動作各一個名字、都是 `event`、不記前後值；帳號識別碼不算個資；不記退回作業的筆數；搜尋加入順便結清邀請不另寫；受邀者接受時已有那個角色不寫；不補寫歷史；兩句失敗訊息只驗不改；流程圖不動；每組重要的動作各一個並發測試。

## 分層與類別

### 登錄（`app/core/audit_registry.py`，只加資料）

五筆都是 `event`、`task_scope` 為 `required`，沒有任何欄位標 `pii`。

| action               | target_type       | target_id      | `details` 欄位         | 說明                                                     |
| :------------------- | :---------------- | :------------- | :--------------------- | :------------------------------------------------------- |
| `task.archived`      | `task`            | 任務識別碼     | 無                     | 操作者、時間與任務都在欄位上，不需要其他資料             |
| `member.added`       | `task_membership` | 成員資格識別碼 | `user_id`、`task_role` | 搜尋加入與受邀者接受共用同一個動作，兩者的差別只在操作者 |
| `member.deactivated` | `task_membership` | 同上           | 同上                   |                                                          |
| `member.activated`   | `task_membership` | 同上           | 同上                   |                                                          |
| `member.removed`     | `task_membership` | 同上           | 同上                   |                                                          |

- `user_id`：`AuditFieldSpec("user_id", pii=False, max_length=36)`，值是被異動的帳號識別碼（UUID 字串）。
- `task_role`：`AuditFieldSpec("task_role", pii=False, allowed_values=frozenset({"project_leader", "reviewer", "annotator"}))`。`core` 不能 import `task`，所以字串寫死在登錄裡，單元測試與 `app.core.permissions.TASK_ROLES` 比對，兩邊不一致就失敗（比照 `task.status_changed` 的狀態鍵）。
- 欄位名稱過 `FORBIDDEN_FIELD_FRAGMENTS`：`user_id`、`task_role` 都不含禁用片段。沒有 `name`、`email`、理由文字、邀請連結與權杖，也沒有任何作業或題目內容；`details` 沒有計數欄位。
- 對象選成員資格那一列（不是帳號），理由是同一個人被移除再加入是兩個不同的成員資格；`target_type = task_membership` 與 `user` 不同，所以使用者管理的異動紀錄（`target_type = user`）不會誤列。
- 操作者：`AuditActor.user(principal.user_id, principal.role)`，`role` 是系統角色（`user` 或 `super_admin`），來自 `Principal`、不是 JWT；任務角色不放操作者欄（`record` 也會以 `invalid_actor` 拒絕）。接受邀請的操作者是受邀者自己（`accept` 的 `principal`）；寄出邀請的人不出現。

### 元件

| 層              | 元件                                                                                                                                                                                                     | 職責                                                                                                                                                                                                 | 沿用或新增                           |
| :-------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------- |
| Router          | 既有 `DELETE /tasks/{taskId}`、`POST /tasks/{taskId}/task-memberships`、`PUT …/task-membership-statuses/{membershipId}`、`DELETE …/task-memberships/{membershipId}`、`POST /task-invitation-acceptances` | 不改                                                                                                                                                                                                 | 沿用                                 |
| Service         | `TaskArchiveService.archive`（`service/archiving.py`）                                                                                                                                                   | 影響 1 列之後、commit 之前記 `task.archived`                                                                                                                                                         | 修改                                 |
| Service         | `TaskMemberService.add`、`set_status`、`remove`（`service/members.py`）                                                                                                                                  | 各自在寫入影響 1 列之後記 `member.*`                                                                                                                                                                 | 修改                                 |
| Service         | `TaskMemberInvitationService.accept`（`service/member_invitations.py`）                                                                                                                                  | 邀請被消耗、真的新增成員之後記 `member.added`                                                                                                                                                        | 修改                                 |
| Service         | `MemberEventWriter`（新檔 `service/membership_events.py`）                                                                                                                                               | 把「哪個動作、誰操作、哪個成員資格」組成 `AuditEntry` 並呼叫 `AuditRecorder.record`；不 flush、不 commit；建構時可注入 `AuditRecorder`（測試用的故障注入，比照 `build_task_section_update_service`） | 新增，只用在 `task` 模組             |
| Repository      | `TaskMemberWriteRepository`、`TaskRepository.archive_draft`                                                                                                                                              | 不改查詢；`set_status`、`mark_removed` 本來就回「有沒有影響 1 列」，service 現在才使用這個回傳值                                                                                                     | 沿用                                 |
| core            | `AuditRecorder`、`AuditActor`、`AuditEntry`、`AuditEntryError`、`AUDIT_REGISTRY`                                                                                                                         | 寫入規則、檢查、不可變                                                                                                                                                                               | 沿用（`audit_registry.py` 只加資料） |
| Model           | `AuditEvent`（`app/core/audit.py`）                                                                                                                                                                      | 沿用，不加欄                                                                                                                                                                                         | 沿用                                 |
| Pydantic schema | 無異動                                                                                                                                                                                                   | 回應、請求都不變                                                                                                                                                                                     | —                                    |

新增共用元件的搜尋：`MemberEventWriter` 不是共用元件，只在 `task` 模組內，所以沒有「給使用者的介面說明」。搜過 `rg "AuditRecorder" backend/app`：已有的呼叫者是 `account`、`admin`、`task/service/status_changes.py`、`task/service/settings.py` 與 `dataset`，沒有哪一個處理「任務成員」，所以新增；它沒有放進 `status_changes.py`，因為那裡只處理任務狀態的轉換。五個成員動作只在 `task` 模組寫入，所以不放 `app/core/`。

```mermaid
classDiagram
  direction LR
  class TaskArchiveService {
    <<service archiving.py 修改>>
    +__init__(db AsyncSession, *, roles TaskRoleReader, tasks TaskRepository | None, locks TaskMemberWriteRepository | None, recorder AuditRecorder | None)
    +archive(principal Principal, task_id UUID, now datetime) None
  }
  class TaskMemberService {
    <<service members.py 修改>>
    +__init__(db AsyncSession, *, mail_configured bool, clock Clock, recorder AuditRecorder | None)
    +add(grant AccessGrant, request TaskMembershipCreate) TaskMemberData
    +set_status(grant AccessGrant, membership_id UUID, status str) TaskMemberData
    +remove(grant AccessGrant, membership_id UUID) None
  }
  class TaskMemberInvitationService {
    <<service member_invitations.py 修改>>
    +accept(principal Principal, token str) bool
  }
  class MemberEventWriter {
    <<service membership_events.py 新增>>
    +__init__(db AsyncSession, *, recorder AuditRecorder | None)
    +record(action MemberAction, principal Principal, task_id UUID, membership_id UUID, user_id UUID, task_role TaskRole, now datetime) None
  }
  class TaskMemberWriteRepository {
    <<repository 沿用>>
    +lock_task(task_id UUID, leader_user_id UUID | None, now datetime) bool
    +add_active(task_id UUID, user_id UUID, task_role TaskRole, now datetime) UUID
    +set_status(task_id UUID, membership_id UUID, from_status str, to_status str, now datetime) bool
    +mark_removed(task_id UUID, membership_id UUID, now datetime) bool
  }
  class TaskRepository {
    <<repository 沿用>>
    +archive_draft(task_id UUID, actor_id UUID, now datetime) bool
  }
  class AuditRecorder {
    <<core.audit 沿用>>
    +record(session AsyncSession | Session, entry AuditEntry) AuditEvent | None
  }
  class AuditActor {
    <<core.audit 沿用>>
    +user(user_id UUID, role str) AuditActor
  }
  class AuditEntry {
    <<core.audit 沿用>>
    +action str
    +target_type str
    +target_id str
    +actor AuditActor
    +task_id UUID | None
    +details Mapping
  }
  class AuditEvent {
    <<model core.audit 沿用>>
    +id int
    +actor_user_id UUID | None
    +actor_role str
    +action str
    +task_id UUID | None
    +target_type str
    +target_id str
    +payload_summary dict
    +pii_values dict | None
    +request_id str | None
    +occurred_at datetime
  }
  TaskArchiveService --> TaskRepository : archive_draft
  TaskArchiveService --> TaskMemberWriteRepository : lock_task
  TaskArchiveService ..> AuditRecorder : record(task.archived)
  TaskMemberService --> TaskMemberWriteRepository
  TaskMemberService --> MemberEventWriter
  TaskMemberInvitationService --> TaskMemberWriteRepository
  TaskMemberInvitationService --> MemberEventWriter
  MemberEventWriter --> AuditRecorder : record(member.*)
  MemberEventWriter ..> AuditActor
  MemberEventWriter ..> AuditEntry
  AuditRecorder ..> AuditEvent : session.add
```

### 寫在哪裡、怎麼回復

共同做法：事件在鎖住任務（`lock_task`）之後、該寫入「影響 1 列」之後、`commit` 之前加進同一個 session；`AuditRecorder.record` 是同步、不做 I/O，只 `session.add`，真正的 INSERT 在之後第一次 flush（讀回那一列的查詢會自動 flush）或 commit 時送出。所以：

- 事件被登錄或欄位規則拒絕（`AuditEntryError`，是程式錯誤）時，在 `record` 裡就丟出，什麼都還沒 add。
- 事件的 INSERT 失敗（資料庫錯誤）時，在 flush 或 commit 丟出。
- 兩種都落在現有的 `try … except BaseException: await self._db.rollback(); raise`，整筆（封存或成員異動、被退回的作業、結清的邀請、事件）一起 rollback，例外原樣往上傳，由 `UnhandledExceptionMiddleware` 回 `500 INTERNAL_ERROR`。不接住、不轉成 `4xx`、不重試。使用者重試時整件事重新來過。
- 事件的 `occurred_at` 要是那一次異動自己的 `now`（只讀一次）。`AuditRecorder` 的時鐘在建構時給定，所以預設的記錄器每次呼叫才以 `clock=lambda: now` 建出；注入的記錄器只用在測試的故障替身，不用來決定時間。因此：封存的 `archived_at`、成員的 `updated_at` 與事件時間相同（03-01 §資料欄位）。

| 函式                                 | 寫在哪                                                                                                                  | 之後鎖                               | 「什麼都沒改」是指                                                                                                                                           | 寫事件的條件                                                                                                               |
| :----------------------------------- | :---------------------------------------------------------------------------------------------------------------------- | :----------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------- |
| `TaskArchiveService.archive`         | `lock_task` 與 `archive_draft` 都回真之後、`commit` 之前                                                                | 已鎖任務                             | `lock_task` 回假，或 `archive_draft` 影響 0 列（不是草稿、已封存），進 `_refusal` 丟 `404`／`403`／`409`                                                     | 只在兩者都成立                                                                                                             |
| `TaskMemberService.add`              | `add_active` 成功（重複由 `IntegrityError` 轉 `TaskMemberDuplicateError`）、`delete_matching` 結清邀請之後、`_row` 之前 | 已鎖任務                             | 帳號不可用、已持有該角色而丟錯                                                                                                                               | 只在新增了成員資格那一列時；結清邀請不另寫                                                                                 |
| `TaskMemberService.set_status`       | `self._writes.set_status` 回真之後、呼叫 lapse 處理器之前                                                               | 已鎖任務                             | 目標狀態等於現況：現有程式 `rollback` 後回那一列，維持；最後一位專案負責人的停用丟 `TaskLastLeaderError`                                                     | 只在條件式 `UPDATE` 影響 1 列時；影響 0 列在已鎖任務下不可能發生，視為伺服器故障（丟 `LookupError`，rollback），不靜默略過 |
| `TaskMemberService.remove`           | `mark_removed` 回真之後、刪除名冊與 lapse 處理器之前                                                                    | 已鎖任務                             | 找不到、已移除（`_member` 丟 `404`）、最後一位專案負責人（`409`）                                                                                            | 只在 `mark_removed` 影響 1 列時；影響 0 列同上視為伺服器故障                                                               |
| `TaskMemberInvitationService.accept` | 邀請以 `delete` 消耗成功、`add_active` 成功之後、`commit` 之前                                                          | `lock_task(task_id, None, now)` 之後 | 邀請不存在、Email 不符、任務已封存、邀請已被別人消耗：全部回 `False` 並 `rollback`；受邀者本來就有那個角色：只消耗邀請、不新增成員（`accept` 照舊回 `True`） | 只在 `add_active` 真的執行時                                                                                               |

受邀者接受時的操作者是 `accept` 收到的 `principal`（受邀者自己）；`MemberEventWriter.record` 一律收呼叫者的 `Principal`，搜尋加入、停用、啟用、移除傳 `grant.principal`。

並發：封存與成員異動共用 `lock_task`（PostgreSQL 列鎖、SQLite 寫入鎖），一次一個；鎖到之後才判斷「狀態是否真的改變」，所以兩個人同時停用同一個人，只有先拿到鎖的那一個寫事件，後來的看到狀態已相同、不寫。`record` 本身不判斷並發（backend-modules §稽核紀錄 的「並發」），所以事件一定要在 `lock_task` 之後。

### 讀取端不會讀到新事件

| 讀的人                                                                    | 怎麼挑列                                                                         | 新事件會被挑到嗎                                                              |
| :------------------------------------------------------------------------ | :------------------------------------------------------------------------------- | :---------------------------------------------------------------------------- |
| 06-01 使用者管理的異動紀錄（`AccountChangeRepository`）                   | `target_type = 'user'`、`target_id` 是該帳號、`action IN ACCOUNT_CHANGE_ACTIONS` | 不會：新事件的 `target_type` 是 `task` 與 `task_membership`，動作也不在清單裡 |
| 06-02 角色設定的操作紀錄（`RoleMatrixChangeRepository`）                  | `action = 'role_permission.updated'` 加對象種類與識別碼                          | 不會                                                                          |
| 03-03 抽樣設定的隔離變更（`TaskSectionRepository.last_isolation_change`） | `task_id` 與 `action = 'task.isolation_changed'`                                 | 不會（同一個 `task_id`，但動作不同）                                          |
| 任務詳情與成員管理                                                        | 不讀 `audit_events`                                                              | 不會                                                                          |

所以**讀取端不需要改程式**。S413 靠測試固定這件事（見「測試」），之後有人加新讀者時，測試會提醒要挑動作。

## 關鍵情境

標題用規格書的驗收標準名稱。S259 與 S414 只是驗證既有行為沒被打壞，沒有新的伺服器流程，不另畫圖；S413 的讀取端沒有新流程（上表）。S411 的 (2) 重寄邀請與 (3) 邀請過期是 #1312 才有的路徑，本卡只驗現有的 (1)(4)(5)(6)。

### Scenario: 03-01-S79 封存任務寫一筆稽核事件

```mermaid
sequenceDiagram
  participant Client
  participant Perm as require_permission(task.list.view)
  participant Router as TaskRouter
  participant Service as TaskArchiveService
  participant Repo as TaskRepository
  participant Audit as AuditRecorder（core）
  participant DB
  Client->>Perm: DELETE /api/v1/tasks/{taskId}
  alt 未登入
    Perm-->>Client: 401 AUTH_REQUIRED
  else 授權不通過
    Perm-->>Client: 404 NOT_FOUND 或 403
  else 通過
    Perm->>Router: AccessGrant
    Router->>Service: archive(principal, task_id, now)
    Service->>DB: lock_task（平台成員要仍是專案負責人；系統管理員只要任務未封存）
    Service->>Repo: archive_draft(task_id, principal.user_id, now)
    Repo->>DB: UPDATE task SET archived_at, archived_by_user_id, updated_at WHERE status = draft AND archived_at IS NULL
    alt 沒鎖到或影響 0 列（不是草稿、已封存、已失去角色）
      Service->>DB: rollback（不寫事件）
      Router-->>Client: 404 NOT_FOUND／403 TASK_DELETE_FORBIDDEN／409 TASK_NOT_DRAFT
    else 影響 1 列
      Service->>Audit: record(task.archived, target=task_id, task_id, actor=principal 的 user_id 與系統角色)
      Audit->>DB: session.add(AuditEvent)，occurred_at = now
      Service->>DB: commit（封存與事件一起）
      Router-->>Client: 204（沒有 body，與原本相同）
    end
  end
```

操作者是專案負責人時 `actor_role = user`，是沒有任務角色的系統管理員時 `actor_role = super_admin`。03-01-S80（取消、進了試標而被擋下）就是上圖的 `alt` 前半：沒有事件。

### Scenario: 03-01-S81 稽核事件寫不成就不封存

```mermaid
sequenceDiagram
  participant Client
  participant Router as TaskRouter
  participant Service as TaskArchiveService
  participant Audit as AuditRecorder（core）
  participant DB
  Client->>Router: DELETE /api/v1/tasks/{taskId}（已通過授權）
  Router->>Service: archive(principal, task_id, now)
  Service->>DB: lock_task、archive_draft（影響 1 列）
  Service->>Audit: record(task.archived)
  alt record 拒絕（AuditEntryError）或 INSERT／commit 失敗
    Service->>DB: rollback（封存也撤回，archived_at 與 archived_by_user_id 回到空）
    Service-->>Router: 例外原樣往上傳
    Router-->>Client: 500 INTERNAL_ERROR
  end
```

前端對任何非預期的失敗顯示「刪除未完成，任務仍在列表上，請重試」（`use-delete-task.ts` 的 anything else），所以後端不需要為這一句另設錯誤碼；驗收時確認這個對應（Q8，只驗不改）。

### Scenario: 03-03-S410 成員異動各寫一筆稽核事件

(1)(3)(4)(5) 是專案負責人用成員管理的四個端點；(2) 是受邀者接受邀請。兩張圖：

```mermaid
sequenceDiagram
  participant Client
  participant Perm as require_permission(task.members.manage)
  participant Router
  participant Service as TaskMemberService
  participant Writer as MemberEventWriter
  participant Audit as AuditRecorder（core）
  participant DB
  Client->>Perm: POST 加入／PUT 停用或啟用／DELETE 移除
  alt 未登入、授權不通過
    Perm-->>Client: 401／404／403
  else 通過
    Perm->>Router: AccessGrant
    Router->>Service: add／set_status／remove
    Service->>DB: lock_task(task_id, 專案負責人, now)
    Service->>DB: 讀成員資格、檢查（重複、最後一位專案負責人、帳號不可用）
    alt 檢查不通過，或停用的目標狀態與現況相同
      Service->>DB: rollback（不寫事件）
      Router-->>Client: 409／404 等，或相同狀態回那一列
    else 通過
      Service->>DB: add_active／set_status／mark_removed（影響 1 列）
      Service->>Writer: record(member.added｜deactivated｜activated｜removed, grant.principal, 成員資格, user_id, task_role, now)
      Writer->>Audit: record(session, AuditEntry(對象 task_membership，details = user_id、task_role))
      Service->>DB: （停用與移除）呼叫 lapse 處理器退回作業
      Service->>DB: commit
      Router-->>Client: 200 envelope（成員那一列）／204（移除）
    end
  end
```

```mermaid
sequenceDiagram
  participant Client as 受邀者
  participant P as get_current_principal（core）
  participant Service as TaskMemberInvitationService
  participant Writer as MemberEventWriter
  participant Audit as AuditRecorder（core）
  participant DB
  Client->>P: POST /api/v1/task-invitation-acceptances
  alt 未登入
    P-->>Client: 401 AUTH_REQUIRED
  else 已登入
    P->>Service: accept(principal, token)
    alt 邀請不存在、Email 不符
      Service-->>Client: 200（accepted 為假，什麼都不寫）
    else Email 相同
      Service->>DB: lock_task(task_id, None, now)
      alt 任務已封存，或邀請已被消耗
        Service->>DB: rollback
        Service-->>Client: 200（accepted 為假，不寫事件）
      else 邀請被消耗
        alt 受邀者還沒有這個角色
          Service->>DB: add_active
          Service->>Writer: record(member.added, principal（受邀者自己）, …)
          Writer->>Audit: record(...)
        else 本來就有這個角色
          Note over Service: 只消耗邀請，不新增成員，不寫事件
        end
        Service->>DB: commit
        Service-->>Client: 200（accepted 為真）
      end
    end
  end
```

### Scenario: 03-03-S411 不算成員異動的事不寫稽核事件

沒有新流程，是上面兩張圖的 `alt` 分支：(1) 寄出邀請（`invite`）與 (4) 移除未接受的邀請（`remove_invitation`）本來就沒有呼叫 `MemberEventWriter`；(5) 取消確認不送請求；(6) 繞過畫面對已停用的人再停用，`set_status` 發現狀態相同就 `rollback` 後回傳，不寫。(2) 重寄與 (3) 過期是 #1312 才新增的路徑，由那張卡驗收；本卡不得讓它們寫事件的要求見 system-analysis §跨模組依賴。

### Scenario: 03-03-S412 稽核事件寫不成時成員不變

```mermaid
sequenceDiagram
  participant Client
  participant Router
  participant Service as TaskMemberService
  participant Handler as 作業退回處理器
  participant Audit as AuditRecorder（core）
  participant DB
  Client->>Router: PUT …/task-membership-statuses/{membershipId}（status = disabled）
  Router->>Service: set_status(grant, membership_id, disabled)
  Service->>DB: lock_task、set_status（影響 1 列）
  Service->>Audit: record(member.deactivated)
  Service->>Handler: release（2 筆作業改未指派）
  alt record 拒絕，或 INSERT／commit 失敗
    Service->>DB: rollback（成員仍是啟用、2 筆作業仍指派給他、沒有事件）
    Service-->>Router: 例外原樣往上傳
    Router-->>Client: 500 INTERNAL_ERROR
  end
```

加入、啟用、移除、接受邀請的失敗路徑相同。前端對成員異動失敗顯示 `taskDetail.json` 的 `failed`（中文「操作失敗，請稍後再試。」、英文 `The action failed. Please try again later.`），驗收時確認 500 對得上（Q8）。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`、`docs/diagrams/architecture/data-table-dictionary.mdx`

規劃階段已改完，凡是還沒實作的句子都標「規劃中」，實作後依程式校正：

| 文件                        | 節                                                                              | 異動     | 摘要                                                                                                        |
| :-------------------------- | :------------------------------------------------------------------------------ | :------- | :---------------------------------------------------------------------------------------------------------- |
| `backend-modules.mdx`       | `task` 的 §03-01 任務列表（刪除一段、類別圖、刪除草稿任務的循序圖）             | 修改     | 刪掉「不寫稽核」，寫成「規劃中」的 `task.archived`，影響 1 列之後、commit 之前記，事件寫不進去整筆 rollback |
| `backend-modules.mdx`       | `task` 的 §03-02 新增任務                                                       | 修改     | 把「與刪除草稿任務一樣不寫」改成只說建立任務不寫、封存才寫                                                  |
| `backend-modules.mdx`       | `task` 的 §03-03 成員管理（交接點後新增一條、類別圖、停用與接受邀請兩張循序圖） | 修改     | 五個成員動作的寫入位置與內容；加 `MemberEventWriter`；接受邀請循序圖的順序校正為先消耗邀請、再新增成員      |
| `backend-modules.mdx`       | `core/` 各模組的 `audit_registry.py` 列、§稽核紀錄的「讀取」列                  | 修改     | 規劃中的五筆登錄；說明三個讀取端為何讀不到新事件                                                            |
| `backend-modules.mdx`       | 決策紀錄                                                                        | 新增一列 | 本次依據與取代的舊句子                                                                                      |
| `data-table-dictionary.mdx` | `audit_events` 的「讀取權限」與決策紀錄                                         | 修改     | 把「任務層事件另見 03-03」改成實際的讀取者與「本期只供資料庫查核」；表、欄、型別、限制都不變                |

不需要改 `endpoint-authorization.mdx` 與 `error-codes.mdx`（沒有新端點、角色、錯誤碼）。實作時還有兩處待校正（交給 tasks 列成工作項目）：`backend/app/modules/task/service/archiving.py` 開頭說明寫著「Nothing is audited (clarification D10)」，要改成寫事件並說明失敗時整筆回復（交給後端開發者，屬照呼叫路徑一併修正）；`audit_registry.py` 開頭的說明列出各呼叫者，要補上這五筆。

## 資料模型異動

本次無資料模型異動。

沒有新表、新欄、新索引，也沒有 Alembic migration，所以沒有 down 與雙資料庫的差異要處理：`audit_events` 的十一欄、CHECK `actor_matches_role`、三個索引與只新增的觸發器都沿用。`pnpm check:er` 仍要跑（字典的讀取權限那一格改了字，確認 ER 沒有漂移）。

有幾件雙資料庫的事要在測試裡看到，不是 schema 差異：

- `payload_summary` 是 `json`，SQLite 與 PostgreSQL 都存得下；新事件的 `details` 只有兩個短字串。
- `target_id` 是 `varchar(64)`：UUID 字串 36 字元，沒問題；SQLite 不強制長度，`record` 自己限制 64 字元。
- 並發：PostgreSQL 是列鎖、SQLite 是整檔寫入鎖，兩邊都靠 `lock_task` 序列化；SQLite 沒有 `pg_stat_activity` 可看誰在等，並發測試用現有的 `tests/support/task_lock.py`（它已處理這個差異）。
- 既有的觸發器只拒絕 `UPDATE` 與 `DELETE`，新增事件不受影響；測試清理用 `reset_audit_schema`，任務的測試要改用會清稽核表的 fixture（見「測試」）。

## 給使用者的介面說明

本次無共用元件異動。

`app/core/` 沒有改程式；`audit_registry.py` 只加五筆資料。`AuditRecorder` 的例外分類、同步呼叫、不 flush 不 commit、由呼叫端負責 rollback 都沿用 backend-modules §稽核紀錄 的說明。補充呼叫端的做法：`AuditEntryError` 與事件的資料庫錯誤都是伺服器故障、不是使用者可修正的拒絕，不接住、回 `500`；使用者可修正的拒絕（`404`、`403`、`409`）都發生在寫事件之前，所以一次請求不會同時有拒絕與事件。

## 權限檢查點

- 授權不變，仍是四段順序：登入者與帳號狀態；系統角色與任務成員身分；矩陣的 cell（`task.list.view`、`task.members.manage`，接受邀請只要登入）；附加條件（草稿、仍是有效專案負責人、邀請的 Email 與任務狀態）。本卡不新增操作，權限沒有超出 PRD §權限矩陣。
- 事件只記操作者、時間、任務、成員資格識別碼、帳號識別碼與任務角色：沒有姓名、Email、停用或移除的理由、邀請連結與權杖。
- 測試集答案隔離：事件沒有任何作業、題目或答案欄位；標記員能到達的端點回應都沒有變，也不讀 `audit_events`。`details` 的欄位名稱過 `FORBIDDEN_FIELD_FRAGMENTS`（含 `answer`、`gold`、`ground_truth`）。
- 欄位遮蔽：沒有新的回應欄位；事件本身沒有畫面、沒有端點。

## 技術待決問題

- **交易與 session**：全部沿用 API 的 async session，一個請求一個交易，由 service commit。worker 的同步 session 不涉及，兩者仍分離。
- **效能**：每次異動多一筆 INSERT；封存與成員異動都是低頻操作，沒有疑慮。
- **#1312 的交界**：`accept` 的寫入位置以本卡為基準；事件掛在「成員成為啟用」那一刻、不是「邀請被消耗」那一刻，#1312 改區分已接受與已失效時要保留。
- **歷史資料**：不補寫（已定案）；S79 與 S410 起才有紀錄。

## 測試

後端測試依 testing-agent-rules，單元與整合各一層；整合測試在 SQLite 與 PostgreSQL 都要跑（`audit_db`／`audit_client` 這組 fixture）。現有成員與封存測試若用不會清稽核表的 fixture（它們刪使用者時會被稽核的外鍵擋下），要改用 `audit_db`／`audit_client`；列出「這次請求寫了哪些表」的測試（例如 `WRITTEN` 清單）要加 `audit_events`。

| 層   | 檔案                                                                            | 驗什麼                                                                                                                                                                                                                                                                                                                                                                                                                         |
| :--- | :------------------------------------------------------------------------------ | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 單元 | `backend/tests/unit/test_audit_registry.py`（擴充）                             | 五筆登錄：`event`、`task_scope = required`、`target_type`、欄位集合、沒有任何 `pii`；`task_role` 的允許值等於 `TASK_ROLES`                                                                                                                                                                                                                                                                                                     |
| 單元 | `backend/tests/unit/task/test_membership_events.py`（新）                       | `MemberEventWriter` 對四個動作組出的 `AuditEntry`：操作者是傳入的 `Principal` 的 id 與系統角色、`details` 只有 `user_id` 與 `task_role`、`occurred_at` 等於傳入的 `now`；`record` 丟 `AuditEntryError` 時原樣往上傳；傳入姓名或 Email 形狀的欄位會被登錄拒絕                                                                                                                                                                   |
| 單元 | `backend/tests/unit/task/test_archiving.py`（擴充）                             | 影響 1 列後 `record` 丟錯、commit 失敗兩種：`rollback` 被呼叫、錯誤原樣往上傳、`commit` 沒成功                                                                                                                                                                                                                                                                                                                                 |
| 整合 | `backend/tests/integration/task/test_task_delete_audit.py`（新）                | 03-01-S79：專案負責人與沒有任務角色的系統管理員各一，恰好一筆 `task.archived`，`actor_user_id`、`actor_role`、`task_id`、`target_id`，`occurred_at` 等於 `task.archived_at`；S80：被擋下（已進試標 `409`、無權限 `403`／`404`）與沒送請求都沒有事件；S81：注入失敗的 `AuditRecorder`（`TaskArchiveService` 的 `recorder`）與 `failing_commit`，回 `500`、`archived_at` 與 `archived_by_user_id` 仍空、沒有事件、列表仍有該任務 |
| 整合 | `backend/tests/integration/task/test_task_member_audit.py`（新）                | 03-03-S410 (1)(3)(4)(5)：各做一個操作，恰好多一筆，動作、操作者、`task_id`、`target_type`、`target_id`（成員資格）、`details`；同一個人兩個角色只寫被異動的那一個；搜尋加入同時結清同 Email 邀請仍是一筆；停用與移除後作業被退回也不多事件；建立任務帶進來的專案負責人沒有事件；S411 (5)(6)：已停用再停用、已啟用再啟用、已移除再移除（`404`）、最後一位專案負責人被擋下（`409`）都沒有事件                                    |
| 整合 | `backend/tests/integration/task/test_task_invitation_acceptance_audit.py`（新） | 03-03-S410 (2)：受邀者接受，一筆 `member.added`、操作者是受邀者、寄出邀請的人不出現；已有那個角色、Email 不符、邀請已被移除或已消耗、任務已封存都沒有事件；S411 (1)(4)：寄出邀請、移除未接受的邀請沒有事件                                                                                                                                                                                                                     |
| 整合 | `backend/tests/integration/task/test_task_member_audit_rollback.py`（新）       | 03-03-S412：對加入、停用（有 2 筆已指派作業）、啟用、移除、接受邀請，各以注入失敗的 `AuditRecorder` 與 `failing_commit` 兩種方式失敗：回 `500 INTERNAL_ERROR`，成員資格狀態、被退回的作業、邀請、名冊都和請求前相同，沒有事件；中英文兩種介面語言的回應訊息為通用失敗訊息                                                                                                                                                      |
| 整合 | `backend/tests/integration/task/test_membership_audit_races.py`（新）           | 並發，各用 `held_task`／`start_waiting`：兩個停用同一人只一筆 `member.deactivated`；停用與移除同一人，事件序列與最後狀態一致（先停用後移除兩筆，先移除則停用得 `404` 只一筆）；兩個封存同一任務只一筆 `task.archived`；受邀者接受與專案負責人搜尋加入同一人同一角色，只一筆 `member.added` 且只有一列成員資格；同一邀請連點兩次只一筆                                                                                          |
| 整合 | `backend/tests/integration/task/test_membership_audit_readers.py`（新）         | 03-03-S413：做完封存、加入、停用後，用系統管理員呼叫使用者異動紀錄端點與角色設定操作紀錄端點，用專案負責人讀任務詳情、成員列表與抽樣設定，回應都沒有新事件（比對動作名稱與成員資格識別碼）；另以靜態斷言固定三個讀取端的篩選不含新動作                                                                                                                                                                                         |
| 整合 | `backend/tests/integration/task/test_task_sampling_update.py`（擴充）           | 03-03-S414：草稿任務、隔離開著，只改最少標記者數儲存，`audit_events` 沒有任何新列；S259 既有測試不動，確認仍通過                                                                                                                                                                                                                                                                                                               |
| 整合 | `backend/tests/integration/task/test_membership_audit_leak.py`（新）            | 洩漏檢查：用帶有可辨識姓名與 Email 的帳號做完五種異動，掃五筆事件的每一欄（含 `payload_summary`、`pii_values`、`target_id`），以及請求期間的 log（`caplog`）與五個端點的回應，找不到姓名與 Email；五筆事件的 `pii_values` 都是 `NULL`；回應的欄位集合與本卡之前相同                                                                                                                                                            |

存取與契約的既有測試（授權、錯誤碼、`openapi.json` 匯出比對）不改，用來證明沒有 API 變動。
