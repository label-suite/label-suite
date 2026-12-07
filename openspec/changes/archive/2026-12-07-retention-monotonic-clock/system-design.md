# System Design

## 決定的輸入

主 session 對 system-analysis 待決問題的技術決定，這裡當作已定案的輸入：

| 編號 | 決定                                                                                                                                                                                           | 設計上的落點                                                                                                            |
| :--- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------- |
| T1   | 範圍含頭像回收與孤兒掃描（`avatar_reclaim.py`、`avatar_orphan_sweep.py`、`tasks.py` 的 `reclaim_avatar_objects`），它們與帳號保留期清除有同樣的牆上時鐘預算缺陷、同屬 `account-retention` 規格 | 三個 service 與一個工作函式一起改，見下方「分層與類別」                                                                 |
| T2   | spec 加一個 Scenario：執行中牆上時間往回或往前跳，都不改變時間預算的長度；截止日期仍用牆上時間                                                                                                 | 下方「關鍵情境」第三張圖；Scenario 名稱由 planner 在 spec delta 定稿，暫稱「牆上時間跳動不改變時間預算的長度」          |
| T3   | 建構子形狀由 sd 設計，對照 `AuditPersonalDataPurge`（#934）                                                                                                                                    | 沿用 `clock`（牆上、決定截止日期與確認時間）加 `timer: MonotonicClock = time.monotonic`（量預算），與稽核清除同名同預設 |
| T4   | 不需要「給使用者的介面說明」                                                                                                                                                                   | 見該節                                                                                                                  |

## 分層與類別

分層不變：`tasks.py`（Celery 任務，Router 的對等位置）→ Service → Repository → Model。本次只動 Service 層與 `tasks.py` 的一個函式，Repository、Model 不動。沿用 `app/core/clock.py` 既有的 `Clock`、`MonotonicClock`、`utc_now`、`months_before`；`app/core/` 沒有新增或修改元件（搜過 `core/clock.py`、`core/audit_retention.py`，`MonotonicClock` 已由 #934 提供，不另建新型別）。

```mermaid
classDiagram
  class AccountRetentionTasks {
    <<celery tasks tasks.py>>
    +purge_login_sessions() None
    +purge_refresh_tokens() None
    +purge_registration_requests() None
    +purge_password_reset_requests() None
    +purge_email_change_requests() None
    +reclaim_avatar_files() None
    +reclaim_avatar_objects(db Session, root Path, *, clock Clock = utc_now, timer MonotonicClock = time.monotonic, sweep_policy AvatarOrphanSweepPolicy optional) tuple
  }
  class AccountRetentionService {
    <<service 同步 retention.py>>
    -_clock Clock
    -_timer MonotonicClock
    +__init__(db Session, *, policy RetentionPolicy optional, references SessionReferenceChecker optional, clock Clock = utc_now, timer MonotonicClock = time.monotonic)
    +purge_login_sessions() RetentionOutcome
    +purge_refresh_tokens() RetentionOutcome
    +purge_registration_requests() RetentionOutcome
    +purge_password_reset_requests() RetentionOutcome
    +purge_email_change_requests() RetentionOutcome
    -_in_batches(started float, batch Callable) RetentionOutcome
  }
  class AvatarReclaimService {
    <<service 同步 avatar_reclaim.py>>
    -_clock Clock
    -_timer MonotonicClock
    +__init__(db Session, *, storage UploadStorage, policy AvatarReclaimPolicy optional, clock Clock = utc_now, timer MonotonicClock = time.monotonic, repository AvatarReclaimRepository optional)
    +reclaim(*, deadline float optional) AvatarReclaimOutcome
    -_expired(stop float) bool
  }
  class AvatarOrphanSweepService {
    <<service 同步 avatar_orphan_sweep.py>>
    -_clock Clock
    -_timer MonotonicClock
    +__init__(db Session, *, listing UploadListing, policy AvatarOrphanSweepPolicy optional, clock Clock = utc_now, timer MonotonicClock = time.monotonic, repository AvatarOrphanSweepRepository optional, reclaim_repository AvatarReclaimRepository optional)
    +sweep(deadline float) AvatarOrphanSweepOutcome
  }
  class RetentionPolicy {
    <<dataclass 不變>>
    +time_budget timedelta
  }
  class AvatarReclaimPolicy {
    <<dataclass 不變>>
    +time_budget timedelta
  }
  class Clock {
    <<core.clock 沿用>>
  }
  class MonotonicClock {
    <<core.clock 沿用>>
  }
  AccountRetentionTasks --> AccountRetentionService
  AccountRetentionTasks --> AvatarReclaimService
  AccountRetentionTasks --> AvatarOrphanSweepService
  AccountRetentionService --> RetentionPolicy
  AvatarReclaimService --> AvatarReclaimPolicy
  AccountRetentionService ..> Clock
  AccountRetentionService ..> MonotonicClock
  AvatarReclaimService ..> Clock
  AvatarReclaimService ..> MonotonicClock
  AvatarOrphanSweepService ..> Clock
  AvatarOrphanSweepService ..> MonotonicClock
```

Repository 與 Model 沒有異動，沿用現有的 `RetentionRepository`、`AvatarReclaimRepository`、`AvatarOrphanSweepRepository`，不重畫。

### 設計要點

- **兩個時鐘各管一件事**：`clock` 回傳牆上時間，只用來決定截止日期（13 個曆月、一天寬限、一小時視窗、`expires_at`）、頭像候選的到期判斷（`due_batch(started, …)`）與掃描的確認時間、游標時間；`timer` 回傳單調秒數，只用來量「從開始到現在過了幾秒」。與 `AuditPersonalDataPurge` 同名同預設。
- **`AccountRetentionService`**：每個 `purge_*` 方法先 `now = self._clock()` 算截止日期，再 `started = self._timer()` 記預算起點。`_in_batches(started: float, batch)` 的簽章由 `datetime` 改為 `float`，每批 commit 後以 `self._timer() - started >= self._policy.time_budget.total_seconds()` 判斷是否停止。`RetentionPolicy.time_budget` 與 `RetentionOutcome` 不變。
- **共享 deadline 改成單調秒數**：`reclaim_avatar_objects` 以 `timer()` 加 `AvatarReclaimPolicy.time_budget.total_seconds()` 算一次 deadline，把同一個 `clock` 與同一個 `timer` 交給 `AvatarReclaimService` 與 `AvatarOrphanSweepService`。因此 `reclaim(*, deadline: float | None)` 與 `sweep(deadline: float)` 的 `deadline` 是「該 `timer` 的讀數」，不是 `datetime`。未傳 deadline 時，`reclaim` 以 `self._timer() + time_budget.total_seconds()` 為停止點。deadline 與 `timer` 必須同一個來源；呼叫端傳入別的來源的讀數是呼叫端的錯，不另驗證（讀數本身沒有可驗證的絕對意義）。
- **`AvatarReclaimService.reclaim`**：`started = self._clock()` 保留，專供 `due_batch` 判斷候選是否已滿 24 小時（牆上時間）；停止判斷 `_expired(stop: float)` 改為 `self._timer() >= stop`。
- **`AvatarOrphanSweepService.sweep`**：所有「deadline 到了沒」的比較改為 `self._timer() >= deadline`；`start_cycle`、`advance_cursor`、`complete_cycle` 的時間與寫入候選的 `now` 仍取 `self._clock()`。
- **公開簽章的破壞性**：`reclaim(deadline)`、`sweep(deadline)` 的型別由 `datetime` 改 `float`，建構子新增有預設值的 `timer`。呼叫者只有 `tasks.py` 的 `reclaim_avatar_objects` 與測試（整合測試現以牆上時鐘的步進假時鐘讓預算用完，改用假的單調時鐘）。沒有其他模組呼叫，不涉及跨模組。
- **`AvatarOrphanSweepPolicy`**：不動，它的上限是物件數與目錄項數，不是時間。

## 關鍵情境

### Scenario: 一次沒做完時已確認的批次保留

對應 `account-retention` Requirement「清除可重跑且分批進行」。注入的假單調時鐘在第 2 批 commit 後讀數達預算。

```mermaid
sequenceDiagram
  participant T as purge_login_sessions（task）
  participant W as worker_session
  participant Svc as AccountRetentionService
  participant Repo as RetentionRepository
  participant DB as 資料庫
  T->>W: with worker_session(self.app) as db
  T->>Svc: purge_login_sessions()
  Svc->>Svc: now = clock()（牆上，決定截止日期）
  Svc->>Svc: started = timer()（單調，預算起點）
  loop 每一批
    Svc->>Repo: ended_session_batch(cutoffs, 500)
    Repo->>DB: SELECT … LIMIT 500
    Svc->>Repo: delete_sessions、scrub_source_info
    Svc->>DB: commit
    Svc->>Svc: timer() - started >= 240 秒？
    alt 預算用完（第 2 批之後）
      Svc-->>T: RetentionOutcome(complete=False)；已 commit 的批次保留，其餘留給下一次
    end
  end
  alt 選不到到期列
    Svc-->>T: RetentionOutcome(complete=True)
  end
  alt 某一批出錯
    W->>DB: rollback 這一批；已 commit 的批次保留
    W-->>T: 例外原樣往上丟（不接住）
  end
```

五支 `purge_*`（登入狀態、延續憑證、註冊申請、重設密碼申請、待驗證 Email 變更）共用 `_in_batches`，流程相同，只有批次內容不同。

### Scenario: 先處理到期候選再以剩餘預算掃描

對應 Requirement「每日頭像工作以剩餘預算續跑本人頭像孤兒掃描」，另涵蓋「時間預算用完保留未處理候選」與「時間預算用完時下次從最後已提交位置接續」：共享預算用完時，回收與掃描都不再開始新的候選或物件。

```mermaid
sequenceDiagram
  participant W as reclaim_avatar_files（task）
  participant F as reclaim_avatar_objects
  participant S as AvatarReclaimService
  participant O as AvatarOrphanSweepService
  participant DB as 資料庫
  W->>F: reclaim_avatar_objects(db, root)
  F->>F: deadline = timer() + 240 秒（單調秒數，算一次）
  F->>S: reclaim(deadline=deadline)
  loop timer() < deadline
    S->>S: now = clock()（牆上，判斷候選是否滿 24 小時）
    S->>DB: 每個候選一筆短交易並 commit
  end
  S-->>F: AvatarReclaimOutcome
  F->>O: sweep(deadline)
  alt timer() >= deadline
    O-->>F: 不讀游標、不列舉，complete=False
  else 尚有預算
    loop 每頁、每個物件開始前檢查 timer() < deadline
      O->>DB: 候選與游標同一筆短交易 commit（時間取 clock()）
    end
  end
  F-->>W: (AvatarReclaimOutcome, AvatarOrphanSweepOutcome)
  W->>W: 輸出十四欄固定 log
```

### Scenario: 牆上時間跳動不改變時間預算的長度

對應 T2 新增的 Scenario（名稱由 planner 在 spec delta 定稿）。測試以假的牆上時鐘與假的單調時鐘分別驅動：

```mermaid
sequenceDiagram
  participant Test as 整合測試
  participant Svc as AccountRetentionService / AvatarReclaimService / AvatarOrphanSweepService
  participant DB as 資料庫
  Test->>Svc: 建構，clock=假牆上時鐘、timer=假單調時鐘
  Test->>Svc: 執行一次
  loop 每批之間
    Svc->>DB: 處理並 commit 一批
    alt 假牆上時鐘往回跳或往前跳（含跳過整個預算）
      Note over Svc: 單調讀數不受影響，預算既不提早用完、也不延長
    end
    alt 假單調時鐘讀數累積達 240 秒
      Svc-->>Test: complete=False，不再開新批次
    end
  end
  Note over Svc: 截止日期仍由 clock() 決定：把牆上時鐘改到不同時刻，被選中的列隨之改變
```

驗證點：牆上時間往前跳過預算長度，單調時鐘沒走滿，仍繼續處理；牆上時間往回跳，單調時鐘走滿，仍停止。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`（規劃階段已先改好）

| 節                                                                                  | 異動     | 摘要                                                                                                                                            |
| :---------------------------------------------------------------------------------- | :------- | :---------------------------------------------------------------------------------------------------------------------------------------------- |
| §account 的 `retention.py`、`avatar_reclaim.py`、`avatar_orphan_sweep.py`、Tasks 列 | 修改     | 預算以注入的 `timer`（`MonotonicClock`）量、截止日期與確認時間仍取 `clock`；共享 `deadline` 為單調秒數；`reclaim_avatar_objects` 加 `timer`     |
| §account 的 Class Diagram                                                           | 修改     | `AccountRetentionService`、`AvatarReclaimService`、`AvatarOrphanSweepService` 建構子加 `timer`，`reclaim`、`sweep` 的 `deadline` 型別改 `float` |
| §account 的 Sequence Diagram                                                        | 修改     | 每日清除登入狀態、每日安全回收頭像、每日分頁確認孤兒頭像三張圖標明單調計時                                                                      |
| 決策紀錄                                                                            | 新增一列 | 2026-12-07，#944                                                                                                                                |

「後端基礎建設」節與 `clock.py` 列不動：`MonotonicClock` 與其用法的描述已在 #934 寫入。

## 資料模型異動

本次無資料模型異動。不動字典與 ER，不需 Alembic migration；`RetentionPolicy.time_budget` 等欄位為程式內設定，不是資料表欄位。SQLite 與 PostgreSQL 行為沒有差異（`time.monotonic` 與資料庫無關）。

## 給使用者的介面說明

本次無共用元件異動：`app/core/` 沒有新增或修改任何元件，`MonotonicClock` 已存在。account 模組內三個 service 的建構子新增有預設值的 `timer`，呼叫端（`tasks.py` 以預設建構子建立服務）不需改；預設行為由牆上時鐘改為單調計時，在牆上時間往回跳時不再超時續跑。

## 權限檢查點

無。這些是每日排程工作，不經 API、不經使用者操作，沒有角色判定與欄位遮蔽；日誌只含計數（沿用現有的固定欄位 log，不寫帳號、物件鍵或路徑）。測試集答案不涉及。

## 技術待決問題

| #   | 問題                                                                                                      | 處理                                                                      |
| :-- | :-------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------ |
| 1   | `deadline` 由 `datetime` 改為 `float`，是公開簽章變更；若之後有別的呼叫者傳牆上時間的 deadline 會型別錯誤 | 型別檢查（mypy）會攔下；目前呼叫者只有 `tasks.py` 與測試，tasks.md 一併改 |
| 2   | 交易邊界與 session 不變：worker 的 sync session，每批（或每個物件）一筆交易；API 的 async session 不涉及  | 無需處理                                                                  |
