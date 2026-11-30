# System Design

本 change 在既有的 `account` 模組加兩件事：**登入失敗鎖定**（01-05-S45、01-01-S46）與**登入狀態紀錄與三種暫存紀錄的每日清除**（01-05-S39～S44，加上字典 §待決 第 1、4、5 列）。沒有新端點；`POST /api/v1/sessions`（`createSession`）多一種錯誤回應。01-05-S22 與 8 條「已實作未標」加 S32 只補測試標籤，不需要設計。

依據的裁定（Issue #726，維護者 2026-11-30）：

| 裁定                                                                                                       | 對設計的意義                                                                               |
| :--------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------- |
| 擋住的 30 分鐘內正確密碼也擋                                                                               | 鎖定判斷在查帳號、驗密碼**之前**                                                           |
| 成功登入一次歸零；鎖 30 分鐘過後從 0 重算；失敗之間不另設時間窗                                            | 計數鍵在達到 10 次之前**沒有 TTL**；第 10 次時才設 30 分鐘 TTL；成功就刪鍵                 |
| Google 登入不受影響                                                                                        | 只有 `PasswordLoginService` 接鎖定，`GoogleLoginService` 不動                              |
| 帳號不存在、沒有本地密碼、已停用的失敗一律計數                                                             | 計數與帳號查詢無關，鍵只看「正規化 Email 加來源位址」                                      |
| 計數服務（Redis）無法使用時放行、不計數、記 log                                                            | 計數服務的錯誤在 service 層轉成放行，寫一行不含個資的 `WARNING`                            |
| 鎖定文案沿用既有錯誤橫幅（中英各一句）                                                                     | 後端只需讓前端分得出「被鎖定」；文字由前端 i18n 負責                                       |
| 13 個月保留，每日清除登記成 #857 的每日工作；「最多多留一天」以清除正常跑完為前提                          | 每日工作冪等、分批、在 300 秒內結束，做不完留給隔天                                        |
| 採用技術建議 #4：結束時刻取兩條期限較早到的那一刻                                                          | 沒有 `revoked_at` 的自然到期，以 `min(started_at + 90 天, last_seen_at + 7 天)` 當結束時刻 |
| 採用技術建議 #5：S41 以測試替身驗；S42 記 `partial`／`moved` 給標記工作區的 issue                          | 「是否仍被引用」做成可注入的 Protocol，預設「沒有引用」                                    |
| 採用技術建議 #6：8 條已實作未標加 S32 在本單補標                                                           | 只動測試，見 §測試                                                                         |
| 採用技術建議 #7：refresh token、註冊申請、重設申請也登記每日清除；refresh token 在所屬登入狀態結束後即可清 | 四支每日工作                                                                               |

## 分層與類別

### 元件清單

位置都在 `backend/` 之下。「沿用」是 `app/core/` 或既有模組已有、本次只呼叫的元件（依 `backend-modules.mdx` §`core/` 各模組 與 §account）。

| 元件                                                                         | 位置                                                         | 新增／修改／沿用     | 職責                                                                                                                                                                                                                                                                                                                                                                 |
| :--------------------------------------------------------------------------- | :----------------------------------------------------------- | :------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `create_session`（router handler）                                           | `app/modules/account/router.py`                              | 不改程式             | 照舊組 `SourceInfo`、呼叫 `PasswordLoginService.login`；鎖定錯誤經既有的 `AppError` handler 變成錯誤外層。只在 `responses=` 多宣告 `429`                                                                                                                                                                                                                             |
| `PasswordLoginService`                                                       | `app/modules/account/service/login.py`                       | 修改                 | `login()` 在正規化 Email 之後、查帳號之前呼叫 `LoginLockoutService.admit()`；commit 成功之後呼叫 `succeeded(ticket)`。建構子多收 `lockout`                                                                                                                                                                                                                           |
| `get_password_login_service`                                                 | 同上                                                         | 修改                 | 多注入 `Depends(get_login_lockout_service)`                                                                                                                                                                                                                                                                                                                          |
| `LoginLockoutService`                                                        | `app/modules/account/service/lockout.py`（新檔）             | 新增                 | 鎖定的唯一判斷處：組計數鍵、`admit()` 決定放行或丟 `LoginLockedError`、`succeeded()` 歸零；計數服務不可用時放行並記 `WARNING`                                                                                                                                                                                                                                        |
| `LoginLockoutPolicy`                                                         | 同上                                                         | 新增                 | 凍結 dataclass：`max_attempts = 10`、`lock_duration = 30 分鐘`；建構時不合理（次數小於 1、時長不為正）丟 `ValueError`，與 `PasswordResetPolicy` 同一個寫法                                                                                                                                                                                                           |
| `LockoutTicket`                                                              | 同上                                                         | 新增                 | `admit()` 的回傳：`key`（計數鍵）與 `counted`（這次有沒有真的計入）；`succeeded()` 只在 `counted` 時刪鍵                                                                                                                                                                                                                                                             |
| `LoginFailureStore`（Protocol）                                              | 同上                                                         | 新增                 | `attempt(key, max_attempts, lock_seconds) -> bool`（是否放行）、`clear(key) -> None`；任何連線或逾時錯誤一律丟 `LoginFailureStoreUnavailable`                                                                                                                                                                                                                        |
| `LoginFailureStoreUnavailable`                                               | 同上                                                         | 新增                 | 沒有文字的例外，只供 service 判斷「計數服務不可用」                                                                                                                                                                                                                                                                                                                  |
| `create_login_failure_store(settings)`、`get_login_lockout_service(request)` | 同上                                                         | 新增                 | 前者由 `app.main` 的 lifespan 呼叫，回 `RedisLoginFailureStore`；後者是依賴工廠，從 `app.state.login_failure_store` 與 `app.state.token_keys.lockout` 組服務                                                                                                                                                                                                         |
| `RedisLoginFailureStore`                                                     | `app/modules/account/repository/login_failures.py`（新檔）   | 新增                 | 以 `redis.asyncio.Redis` 連 `REDIS_URL` 的 `/2`；`attempt` 是一段 Lua 腳本（原子），`clear` 是 `DEL`；連線與讀寫逾時各 0.5 秒；`aclose()` 由 lifespan 在關閉時呼叫                                                                                                                                                                                                   |
| `LoginLockedError`                                                           | `app/modules/account/service/errors.py`                      | 新增                 | `429`、`ACCOUNT_LOGIN_LOCKED`、訊息鍵 `account.login_locked`，不帶參數（碼與狀態由 `api-contract.md` 定案並寫進 `error-codes.mdx`）                                                                                                                                                                                                                                  |
| `account.login_locked`                                                       | `app/i18n/zh-TW/messages.json`、`app/i18n/en/messages.json`  | 新增                 | 兩語系各一句，字面同維護者確認的鎖定文案                                                                                                                                                                                                                                                                                                                             |
| `AccountRetentionService`                                                    | `app/modules/account/service/retention.py`（新檔）           | 新增                 | **同步** service，只給每日工作用。四個方法各清一種紀錄、各回 `RetentionOutcome`；每一批一筆交易、自己 commit；時間預算用完就停                                                                                                                                                                                                                                       |
| `RetentionPolicy`                                                            | 同上                                                         | 新增                 | 凍結 dataclass：`session_retention_months = 13`、`token_grace_after_natural_end = 1 天`、`batch_size = 500`、`time_budget = 240 秒`；登入狀態的兩條期限、註冊申請的保留、重設申請的時間窗都從既有的 `SessionPolicy`、`RegistrationPolicy`、`PasswordResetPolicy` 取，不另寫數字                                                                                      |
| `RetentionOutcome`                                                           | 同上                                                         | 新增                 | `removed`、`scrubbed`、`batches`、`complete`（是否在預算內清完）                                                                                                                                                                                                                                                                                                     |
| `SessionReferenceChecker`（Protocol）、`NoSessionReferences`                 | 同上                                                         | 新增                 | `referenced(db, session_ids) -> set[UUID]`：回傳仍被標記作業引用的登入狀態。目前沒有任何標記作業的表，預設實作回空集合；04 的 change 實作它並接上（見 §技術待決 T6）                                                                                                                                                                                                 |
| `months_before(moment, months)`                                              | 同上（模組內函式）                                           | 新增                 | 往前推整數個曆月；目標月份沒有那一天時取該月最後一天（3 月 31 日往前 13 個月是前一年 2 月底）                                                                                                                                                                                                                                                                        |
| `RetentionRepository`                                                        | `app/modules/account/repository/retention.py`（新檔）        | 新增                 | 收同步 `Session`；選出一批到期登入狀態、刪除（先刪其 refresh token）、清 `source_info`、分批刪 refresh token、註冊申請與重設申請。不 commit                                                                                                                                                                                                                          |
| `purge_statements.py`                                                        | `app/modules/account/repository/purge_statements.py`（新檔） | 新增                 | 清除過期註冊申請與舊重設申請的條件只寫一處；既有的 `RegistrationRequestRepository.purge_expired`、`PasswordResetRequestRepository.purge_before`（請求內順手清除）與 `RetentionRepository` 共用                                                                                                                                                                       |
| `repository.py` → `repository/` 套件                                         | `app/modules/account/repository/`                            | 修改（搬移）         | 現有 347 行（B11 的計數方式），加上本次的方法會超過 400 行；比照 `service/` 拆成套件，`__init__.py` re-export，既有呼叫端的 import 不變                                                                                                                                                                                                                              |
| 四支每日工作                                                                 | `app/modules/account/tasks.py`（新檔）                       | 新增                 | `purge_login_sessions`、`purge_refresh_tokens`、`purge_registration_requests`、`purge_password_reset_requests`：`@shared_task(bind=True, ignore_result=True, max_retries=0)`、不收參數；以 `open_worker_session` 開一個同步 session 交給 `AccountRetentionService`，結束寫一行固定欄位的 log                                                                         |
| `TASK_MODULES`、`DAILY_JOBS`                                                 | `app/worker.py`                                              | 修改                 | `TASK_MODULES` 加 `"app.modules.account.tasks"`；`DAILY_JOBS` 加四列 `DailyJob`（名稱同 task 函式名，`soft_time_limit`、`time_limit` 用預設 270／300）。task 以字串引用，`app.worker` 不 import 業務模組                                                                                                                                                             |
| `create_sync_engine`、`open_worker_session`                                  | `app/core/db.py`                                             | 新增                 | worker 的同步 engine 與「一個 task 一個 session」的 context manager（B3）；見 §worker 的同步資料庫連線                                                                                                                                                                                                                                                               |
| `DatabaseSettings.sync_database_url()`                                       | `app/core/config.py`                                         | 新增                 | Lite：`sqlite:///<絕對 SQLITE_PATH>`；正式：`postgresql+psycopg2://…`（由已正規化的 `postgresql+asyncpg://` 改寫）                                                                                                                                                                                                                                                   |
| `Settings.lockout_redis_url()`                                               | `app/core/config.py`                                         | 新增                 | `with_redis_database(redis_url, 2)`（沿用 `config_shapes.with_redis_database`）                                                                                                                                                                                                                                                                                      |
| `TokenKeys.lockout`                                                          | `app/core/tokens.py`                                         | 修改                 | 第四把用途金鑰，`HMAC-SHA256(AUTH_SECRET, "label-suite/login-lockout")`；`repr` 不顯示                                                                                                                                                                                                                                                                               |
| `_lifespan`                                                                  | `app/main.py`                                                | 修改                 | 啟動時 `app.state.login_failure_store = create_login_failure_store(settings)`（不開連線），關閉時 `aclose()`                                                                                                                                                                                                                                                         |
| `psycopg2-binary`                                                            | `backend/pyproject.toml`                                     | 新增依賴（`uv add`） | 正式層 worker 的同步驅動；`app` 不直接 import 它（SQLAlchemy 方言載入），`test_runtime_dependencies.py` 斷言它在執行期依賴閉包內                                                                                                                                                                                                                                     |
| 沿用                                                                         | `app/core/`                                                  | 沿用                 | `clock.utc_now`／`Clock`（B13）、`email_identity.normalize_email`、`errors.AppError` 與 handler、`config_shapes.with_redis_database`、`celery_app.settings_of`、`db.UtcDateTime`、`db.Base`；`app/scheduler/jobs.DailyJob`、`observability.install_daily_job_log`（每日工作的 `dailyJob=` 行自動有，task 不自己寫）、`scripts/run_daily_jobs`（本機與 e2e 手動觸發） |
| 沿用                                                                         | `app/modules/account/`                                       | 沿用                 | `SessionPolicy`（兩條期限）、`RegistrationPolicy.purge_before`、`PasswordResetPolicy.window_start`、`SourceInfo`（來源位址）、`AccountSession`／`AccountRefreshToken`／`AccountRegistrationRequest`／`AccountPasswordResetRequest` 四個 model（欄位不變）                                                                                                            |

**新增共用元件前搜過的地方（R1）**：

- 計數：`app/` 裡唯一用 Redis 的是 Celery broker 與 `app/mail/service.py` 的例外分類，沒有可重用的計數器；註冊與重設申請的「每小時 5 次」是資料庫列計次，不適用「沒有時間窗、到 10 次才開始 30 分鐘」的規則，而且 ADR-004 D7 指定放 Redis
- 雜湊鍵：`app/core/tokens.py` 已有以用途標籤衍生金鑰的 `TokenKeys`，加第四把，不另寫 HMAC 工具
- worker 的資料庫：`app/core/db.py` 只有 async engine；`backend-modules.mdx` §已知限制「worker 的同步資料庫連線」寫明第一個讀寫資料庫的 task 才引入，本 change 就是那一個（是否該拆成獨立 issue 見 §技術待決 T1）
- 月份運算：`app/core/clock.py` 只有「現在」，標準庫沒有曆月加減，`pyproject.toml` 沒有 `python-dateutil`；只有本模組需要，放 `retention.py` 的模組內函式，不放 `core`
- 每日工作：`app/scheduler/` 已提供登記、觸發、log 與手動指令，本 change 只登記，不改排程核心

### 為什麼這樣設計

**鎖定：計入在驗密碼之前（先登記這一次嘗試，成功再歸零）。** 若在失敗之後才加一，兩個以上同時送出的請求都會在計數 9 時通過檢查，一次並發就能多試好幾次；把「檢查並計入」做成一段原子的 Lua 腳本，同一個鍵在一個鎖定週期裡最多只有 10 次真正驗過密碼。成功登入時刪鍵，等於「成功一次就歸零」。被擋住的那一次不計入，所以 30 分鐘一到鍵自然消失、從 0 重算，不會因為使用者一直試而延長。

Lua 腳本（`KEYS[1]` 是計數鍵，`ARGV[1]` 是上限 10，`ARGV[2]` 是 1800 秒）：

```lua
local n = tonumber(redis.call('GET', KEYS[1]) or '0')
if n >= tonumber(ARGV[1]) then
  return 0                                   -- locked: not counted, TTL untouched
end
n = redis.call('INCR', KEYS[1])
if n >= tonumber(ARGV[1]) then
  redis.call('EXPIRE', KEYS[1], ARGV[2])     -- the 10th attempt starts the 30 minutes
end
return 1                                     -- allowed
```

第 10 次嘗試時鍵到 10 並開始 30 分鐘；那一次若密碼正確就刪鍵、照常登入；若錯誤，第 11 次起一律擋（01-05-S45、01-01-S46 的「第十一次送出」）。在達到 10 之前鍵沒有 TTL，符合「失敗之間不另設時間窗」。

**計數鍵不放個資。** 鍵是 `login-lockout:v1:` 加 `HMAC-SHA256(TokenKeys.lockout, 正規化 Email + "\n" + 來源位址)` 的十六進位。Email 的熵很低，單純雜湊可被字典還原；用 `AUTH_SECRET` 衍生的金鑰，拿到 Redis 內容也還原不出是誰。來源位址取 `SourceInfo.address`（信任代理之後的位址，`trusted-proxy-client-ip`），取不到時是空字串，仍照樣計數。正規化後超過 254 字的 Email 不可能有帳號，但仍要計數（裁定：一律計數）：以同一套 NFKC 加 casefold 的結果當鍵，不截長度。

**不透露帳號存不存在。** 鎖定判斷完全在查帳號之前，用的鍵與回應都和帳號存不存在無關；已註冊與未註冊的 Email 在同樣次數之後得到同一個 `429` 與同一句。被擋住時不查資料庫、不驗密碼，所以回應時間也與帳號無關。

**計數服務無法使用時放行。** Store 把 `redis.exceptions.RedisError`、`OSError`、`TimeoutError` 一律轉成沒有文字的 `LoginFailureStoreUnavailable`；service 接住後放行、回傳 `counted=False` 的 ticket，寫一行 `WARNING` `loginLockout=unavailable step=admit excType=<型別>`；成功後的歸零失敗寫 `step=succeeded`。log 不含 Email、位址、鍵與 Redis 位址（`backend-modules.mdx` §log 安全規則）。連線與讀寫逾時各 0.5 秒，Redis 掛掉時登入最多慢約一秒。

**清除：以「結束時刻」的三個條件判斷，不加欄位。** 一段登入狀態的結束時刻是 `min(revoked_at, started_at + 90 天, last_seen_at + 7 天)`（`revoked_at` 為空時只取後兩者；採用建議 #4）。「結束時刻 ≤ 截止點」等價於三個條件任一成立：

- `revoked_at <= cutoff`
- `started_at <= cutoff - 90 天`
- `last_seen_at <= cutoff - 7 天`

三個都是「欄位 對 參數」的比較，兩種資料庫都不必做日期欄位運算，也不必為「自然到期」補寫 `revoked_at`（清除不產生新狀態）。`cutoff = months_before(now, 13)`。只取 `source_info IS NOT NULL` 的列：已清過個資的列不再處理，所以重跑冪等。

**仍被引用的判定是可注入的 Protocol。** 規格要求「被標記作業引用就只清個資」，但引用登入狀態的表（`task_work_interval`、`annotation_history_event`）還不存在。`AccountRetentionService` 收 `SessionReferenceChecker`，預設 `NoSessionReferences` 回空集合；S41 以測試替身回「被引用」來驗（採用建議 #5）。安全網：那兩張表的 FK 對 `account_session` 是 `RESTRICT`（字典），若將來有引用而沒接上判定，`DELETE` 會被資料庫拒絕、整批 rollback、這支工作記 `outcome=failed`，不會靜默刪掉責任證據。

**refresh token 只清已結束登入狀態的。** 進行中登入狀態的舊 token 要留著，寬限期外重用才認得出疑似盜用（`SessionService.refresh`）。已撤銷的登入狀態，token 查不查得到結果都是 `ACCOUNT_SESSION_INVALID`，立即可清；自然到期而未撤銷的，等結束時刻過了 1 天再清：在那之前回來延續的請求仍得到 `ACCOUNT_SESSION_EXPIRED`；過了之後瀏覽器的 cookie 早已在同一時刻到期（cookie 活到 refresh token 的 `expires_at`），實際不會再送來，所以使用者看到的兩句被動登出訊息不變。

### Class Diagram

只畫這次新增或修改的類別，以及它們直接呼叫的既有類別；Model 只畫本次用到的屬性，表間關聯以 ER 為準。

```mermaid
classDiagram
  direction LR
  class AccountRouter {
    <<router 不改程式>>
    +create_session(request, response, body LoginRequest, service PasswordLoginService) ApiResponse~SessionData~
  }
  class PasswordLoginService {
    <<service 修改>>
    +__init__(db AsyncSession, sessions SessionService, lockout LoginLockoutService, hasher PasswordHasher | None)
    +login(email str, password str, source SourceInfo, now datetime) IssuedSession
  }
  class LoginLockoutService {
    <<service 新增>>
    +__init__(store LoginFailureStore, key bytes, policy LoginLockoutPolicy | None)
    +admit(email str, address str) LockoutTicket
    +succeeded(ticket LockoutTicket) None
    -_key(email str, address str) str
  }
  class LoginLockoutPolicy {
    <<value object 新增>>
    +max_attempts int
    +lock_duration timedelta
  }
  class LockoutTicket {
    <<value object 新增>>
    +key str
    +counted bool
  }
  class LoginFailureStore {
    <<protocol 新增>>
    +attempt(key str, max_attempts int, lock_seconds int) bool
    +clear(key str) None
  }
  class RedisLoginFailureStore {
    <<repository 新增>>
    +from_url(url str) RedisLoginFailureStore
    +attempt(key str, max_attempts int, lock_seconds int) bool
    +clear(key str) None
    +aclose() None
  }
  class LoginLockedError {
    <<AppError 新增>>
    +status_code = 429
    +code = ACCOUNT_LOGIN_LOCKED
    +message_key = account.login_locked
  }
  class SessionService {
    <<service 沿用>>
    +start(user User, source SourceInfo, now datetime) IssuedSession
  }
  class UserRepository {
    <<repository 沿用>>
    +get_by_email(normalized str) User | None
  }
  class TokenKeys {
    <<core/tokens.py 修改>>
    +access bytes
    +csrf bytes
    +oidc_flow bytes
    +lockout bytes
    +derive(secret SecretStr) TokenKeys
  }
  class AccountRetentionTasks {
    <<celery tasks 新增 tasks.py>>
    +purge_login_sessions() None
    +purge_refresh_tokens() None
    +purge_registration_requests() None
    +purge_password_reset_requests() None
  }
  class AccountRetentionService {
    <<service 新增 同步>>
    +__init__(db Session, *, policy RetentionPolicy | None, references SessionReferenceChecker | None, clock Clock = utc_now)
    +purge_login_sessions() RetentionOutcome
    +purge_refresh_tokens() RetentionOutcome
    +purge_registration_requests() RetentionOutcome
    +purge_password_reset_requests() RetentionOutcome
  }
  class RetentionPolicy {
    <<value object 新增>>
    +session_retention_months int
    +token_grace_after_natural_end timedelta
    +batch_size int
    +time_budget timedelta
    +session_cutoff(now datetime) datetime
  }
  class RetentionOutcome {
    <<value object 新增>>
    +removed int
    +scrubbed int
    +batches int
    +complete bool
  }
  class SessionReferenceChecker {
    <<protocol 新增>>
    +referenced(db Session, session_ids Sequence~UUID~) set~UUID~
  }
  class NoSessionReferences {
    <<service 新增>>
    +referenced(db Session, session_ids Sequence~UUID~) set~UUID~
  }
  class RetentionRepository {
    <<repository 新增 同步>>
    +__init__(session Session)
    +ended_session_batch(revoked_before datetime, started_before datetime, seen_before datetime, limit int) list~UUID~
    +delete_sessions(session_ids Sequence~UUID~) int
    +scrub_source_info(session_ids Sequence~UUID~) int
    +delete_tokens_of_ended_sessions(started_before datetime, seen_before datetime, limit int) int
    +delete_registration_requests(before datetime, limit int) int
    +delete_password_reset_requests(before datetime, limit int) int
  }
  class open_worker_session {
    <<core/db.py 新增>>
    +open_worker_session(settings DatabaseSettings) Iterator~Session~
    +create_sync_engine(settings DatabaseSettings) Engine
  }
  class SessionPolicy {
    <<value object 沿用>>
    +absolute_limit timedelta
    +idle_limit timedelta
  }
  class AccountSession {
    <<model 沿用>>
    +id UUID
    +user_id UUID
    +started_at datetime
    +last_seen_at datetime
    +revoked_at datetime | None
    +logged_out_at datetime | None
    +source_info str | None
  }
  class AccountRefreshToken {
    <<model 沿用>>
    +id UUID
    +session_id UUID
  }
  class AccountRegistrationRequest {
    <<model 沿用>>
    +id UUID
    +expires_at datetime
  }
  class AccountPasswordResetRequest {
    <<model 沿用>>
    +id UUID
    +created_at datetime
  }
  AccountRouter --> PasswordLoginService : Depends
  PasswordLoginService --> LoginLockoutService
  PasswordLoginService --> UserRepository
  PasswordLoginService --> SessionService
  PasswordLoginService ..> LoginLockedError : 由 admit 丟出
  LoginLockoutService --> LoginLockoutPolicy
  LoginLockoutService --> LoginFailureStore
  LoginLockoutService ..> LockoutTicket
  LoginLockoutService ..> TokenKeys : lockout 金鑰
  RedisLoginFailureStore ..|> LoginFailureStore
  AccountRetentionTasks ..> open_worker_session
  AccountRetentionTasks --> AccountRetentionService
  AccountRetentionService --> RetentionPolicy
  AccountRetentionService --> SessionPolicy
  AccountRetentionService --> SessionReferenceChecker
  AccountRetentionService --> RetentionRepository
  AccountRetentionService ..> RetentionOutcome
  NoSessionReferences ..|> SessionReferenceChecker
  RetentionRepository ..> AccountSession
  RetentionRepository ..> AccountRefreshToken
  RetentionRepository ..> AccountRegistrationRequest
  RetentionRepository ..> AccountPasswordResetRequest
```

分層對照：Router（`create_session`）→ Service（`PasswordLoginService`、`LoginLockoutService`）→ Repository（`UserRepository`、`RedisLoginFailureStore`）；每日工作是 task（`tasks.py`，地位等同 router 的進入點）→ Service（`AccountRetentionService`）→ Repository（`RetentionRepository`）→ Model。Router 與 task 都不碰 repository。`LoginFailureStore` 這個 Protocol 放在 service 層，Redis 實作放在 repository 層，service 不 import `redis`。

### 狀態：一個計數鍵

```mermaid
stateDiagram-v2
  [*] --> 無鍵
  無鍵 --> 計數中 : 嘗試（INCR 到 1）
  計數中 --> 計數中 : 嘗試（未滿 10，不設 TTL）
  計數中 --> 鎖定中 : 第 10 次嘗試（INCR 到 10，設 30 分鐘 TTL）
  計數中 --> 無鍵 : 登入成功（DEL）
  鎖定中 --> 無鍵 : 第 10 次那一次密碼正確（DEL）
  鎖定中 --> 鎖定中 : 嘗試（回 429，不計入、不延長）
  鎖定中 --> 無鍵 : 30 分鐘到（TTL 過期）
```

登入狀態紀錄本身的狀態不變：清除只會刪整列或把 `source_info` 改成 `NULL`，不寫 `revoked_at`、`logged_out_at`、`started_at`、`user_id`，所以不產生新狀態、不讓已失效的登入狀態復活（01-05 §登入狀態紀錄的保留與到期清理 第 5 條）。

### 交易邊界與 session 生命週期

| 流程     | 交易與 session                                                                                                                                                                                                                                                 | 交易外的動作                                                                                                                                                                       |
| :------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 密碼登入 | 照舊：`get_db` 的 `AsyncSession`，`PasswordLoginService.login` 一筆 commit                                                                                                                                                                                     | `admit()`（Redis）在交易開始前；`succeeded()`（Redis `DEL`）在 commit 之後。Redis 呼叫不在 DB 交易裡（B4：外部呼叫不佔住交易）。commit 失敗（`500`）時這一次照樣算一次嘗試，不補償 |
| 被鎖定   | 不開查詢、不寫資料庫                                                                                                                                                                                                                                           | `admit()` 丟 `LoginLockedError`；`get_db` 的 session 沒有任何語句，照常關閉                                                                                                        |
| 每日工作 | 每支工作一個 `open_worker_session`：建同步 engine（Lite 每條連線 `PRAGMA foreign_keys=ON`、`hide_parameters=True`），開一個 `Session`，**每一批一筆交易、由 `AccountRetentionService` commit**；例外時 rollback、關 session、`dispose()` engine 後往上丟（B3） | 沒有。工作不寄信、不派送其他 task                                                                                                                                                  |

- API 一律 async session，worker 一律同步 session，兩者不共用 engine、不跨請求或跨 task（B3）
- 每日工作一天一次，每次建一個 engine 再 dispose，比在 worker 行程留一個模組層 engine 簡單，也不違反 B3「不存模組層的全域」；連線建立的成本一天四次可忽略
- 每一批獨立 commit：工作中途逾時或失敗，已 commit 的批次照樣生效，隔天從剩下的接著做；這也是冪等的來源（已刪的不存在、已清的不再選到）

### worker 的同步資料庫連線

| 項目        | 做法                                                                                                                                                                                                                                                                                                   |
| :---------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| URL         | `DatabaseSettings.sync_database_url()`：Lite `sqlite:///<絕對 SQLITE_PATH>`（標準庫 `sqlite3`），正式 `postgresql+psycopg2://…`；與 `architecture.mdx` §資料庫雙層 的「worker 推導出 `postgresql+psycopg2://`」一致                                                                                    |
| engine      | `create_sync_engine(settings)`：Lite 先建上層目錄、每條連線 `PRAGMA foreign_keys=ON`；正式 `connect_args={"connect_timeout": 5}`、`pool_pre_ping=True`；兩者 `hide_parameters=True`。與 async 版共用 `NAMING_CONVENTION`、`Base`、`UtcDateTime`（`UtcDateTime` 依 dialect 名稱處理，同步驅動行為相同） |
| session     | `open_worker_session(settings)` 是 context manager：`Session(engine, expire_on_commit=False)`；正常結束關 session、`dispose()`；例外時先 rollback 再關、再 dispose，然後往上丟                                                                                                                         |
| 設定來源    | task 以 `settings_of(self.app)` 取 worker 的 `WorkerSettings`（繼承 `DatabaseSettings`）；拿不到（不是本專案的 Celery app）時丟 `RuntimeError`，不默默跳過                                                                                                                                             |
| Lite 與 e2e | 沒有 worker 與 beat；`run_daily_jobs` 在行程內執行，同步 engine 開同一個 SQLite 檔。API 正在寫時 `sqlite3` 的預設等待 5 秒，量小時足夠                                                                                                                                                                 |

## 關鍵情境

序列圖畫到後端回傳回應為止（HTTP 情境）或每日工作寫完紀錄為止（清除情境）；不畫畫面。標題用規格的驗收名稱；沒有規格驗收列、由裁定而來的行為，標題寫成建議給 `planner` 的 Scenario 名稱並註明。

### Scenario: 登入連續失敗十次被擋

01-05-S45。同一個人（同一個正規化 Email 加同一個來源位址）已連續十次失敗，第十一次送出。

```mermaid
sequenceDiagram
  participant C as Client
  participant R as create_session
  participant L as PasswordLoginService
  participant K as LoginLockoutService
  participant X as RedisLoginFailureStore
  participant Redis as Redis（/2）
  participant U as UserRepository
  participant DB as 資料庫
  C->>R: POST /api/v1/sessions（email、password）
  alt body 欄位驗證失敗
    R-->>C: 422 VALIDATION_ERROR（不到 service，不計入）
  end
  R->>L: login(email, password, source, now)
  L->>L: 正規化 Email（超過 254 字時改用不截長度的正規化值當鍵）
  L->>K: admit(identity, source.address)
  K->>K: key = HMAC(lockout 金鑰, identity 換行 address)
  K->>X: attempt(key, 10, 1800)
  X->>Redis: EVALSHA 計入腳本
  alt 第 1 至第 10 次嘗試
    Redis-->>X: 1（已 INCR，第 10 次時設 TTL 1800）
    X-->>K: True
    K-->>L: LockoutTicket(key, counted=True)
    L->>U: get_by_email(normalized)
    U->>DB: SELECT users
    L->>L: 驗密碼（帳號不存在時空跑一次）、is_active、anonymized_at
    L-->>R: InvalidCredentialsError
    R-->>C: 401 ACCOUNT_INVALID_CREDENTIALS
  else 第 11 次（計數已是 10，TTL 未到）
    Redis-->>X: 0（不 INCR，不動 TTL）
    X-->>K: False
    K-->>L: LoginLockedError
    Note over L,DB: 不查帳號、不驗密碼、不寫資料庫
    L-->>R: LoginLockedError
    R-->>C: 429 ACCOUNT_LOGIN_LOCKED（錯誤外層，message 依語系，不帶任何帳號資訊）
  end
```

### Scenario: 連續失敗十次被擋住

01-01-S46。與上一張同一個行為；這張畫裁定的兩個面向：已註冊與未註冊的 Email 結果相同，以及被擋住期間輸入正確密碼也擋。

```mermaid
sequenceDiagram
  participant C as Client
  participant R as create_session
  participant L as PasswordLoginService
  participant K as LoginLockoutService
  participant Redis as Redis（/2）
  participant DB as 資料庫
  Note over C,DB: 前提：這個鍵已累計 10 次，30 分鐘尚未到
  C->>R: POST /api/v1/sessions（正確密碼，或一個沒有註冊的 Email）
  R->>L: login(...)
  L->>K: admit(identity, address)
  K->>Redis: 計入腳本
  Redis-->>K: 0
  K-->>L: LoginLockedError
  Note over L,DB: 判斷在查帳號之前，所以帳號存在與否、密碼對不對都不影響結果
  L-->>R: LoginLockedError
  R-->>C: 429 ACCOUNT_LOGIN_LOCKED，不發 cookie
  Note over C,Redis: 30 分鐘後 TTL 到期、鍵消失，下一次從 0 重算
```

### Scenario: 登入成功後失敗次數歸零

由裁定「成功登入一次就歸零」而來，01-05、01-01 沒有對應的驗收列；建議 `planner` 在 spec delta 用這個名稱。

```mermaid
sequenceDiagram
  participant C as Client
  participant R as create_session
  participant L as PasswordLoginService
  participant K as LoginLockoutService
  participant S as SessionService
  participant Redis as Redis（/2）
  participant DB as 資料庫
  Note over C,DB: 前提：這個鍵已累計 1 至 9 次
  C->>R: POST /api/v1/sessions（正確的 Email 與密碼）
  R->>L: login(...)
  L->>K: admit(...)
  K->>Redis: 計入腳本
  Redis-->>K: 1
  K-->>L: LockoutTicket(counted=True)
  L->>DB: 查帳號、驗密碼通過
  L->>S: start(user, source, now)
  S->>DB: INSERT account_session、account_refresh_token
  L->>DB: commit
  L->>K: succeeded(ticket)
  K->>Redis: DEL key
  opt Redis 在這一步失敗
    K->>K: WARNING loginLockout=unavailable step=succeeded excType=…（登入照樣成功）
  end
  L-->>R: IssuedSession
  R-->>C: 201 成功外層，三個 cookie
```

### Scenario: 計數服務無法使用時放行登入、不計數並留下紀錄

由維護者 2026-11-30 的裁定而來，沒有規格驗收列；建議 `planner` 在 spec delta 用這個名稱。

```mermaid
sequenceDiagram
  participant C as Client
  participant R as create_session
  participant L as PasswordLoginService
  participant K as LoginLockoutService
  participant X as RedisLoginFailureStore
  participant Log as log（stderr）
  participant DB as 資料庫
  C->>R: POST /api/v1/sessions
  R->>L: login(...)
  L->>K: admit(identity, address)
  K->>X: attempt(...)
  X-->>K: LoginFailureStoreUnavailable（連線被拒、逾時 0.5 秒或任何 RedisError）
  K->>Log: WARNING loginLockout=unavailable step=admit excType=…（不含 Email、位址、鍵）
  K-->>L: LockoutTicket(counted=False)
  L->>DB: 照常查帳號、驗密碼
  alt 失敗
    L-->>R: InvalidCredentialsError
    R-->>C: 401 ACCOUNT_INVALID_CREDENTIALS（這一次沒有計入）
  else 成功
    L->>DB: 開始登入狀態並 commit
    Note over K: counted=False，succeeded 不呼叫 Redis
    L-->>R: IssuedSession
    R-->>C: 201
  end
```

### Scenario: 未滿一年不清除

01-05-S39。結束 11 個月的紀錄不在任何一個條件的範圍內。

```mermaid
sequenceDiagram
  participant T as purge_login_sessions（task）
  participant W as open_worker_session
  participant Svc as AccountRetentionService
  participant Repo as RetentionRepository
  participant DB as 資料庫
  participant Log as log
  T->>W: 開同步 session
  T->>Svc: purge_login_sessions()
  Svc->>Svc: cutoff = months_before(now, 13)
  Svc->>Repo: ended_session_batch(cutoff, cutoff 減 90 天, cutoff 減 7 天, 500)
  Repo->>DB: SELECT id WHERE source_info IS NOT NULL AND（revoked_at <= ? OR started_at <= ? OR last_seen_at <= ?）ORDER BY id LIMIT 500
  DB-->>Repo: 不含結束 11 個月的那一列
  Repo-->>Svc: []
  Svc-->>T: RetentionOutcome(removed=0, scrubbed=0, complete=True)
  T->>Log: accountRetention=login_sessions removed=0 scrubbed=0 batches=0 complete=true
  T->>W: 關 session、dispose engine
```

### Scenario: 滿 13 個月且沒被引用就整筆清除

01-05-S40。

```mermaid
sequenceDiagram
  participant T as purge_login_sessions（task）
  participant Svc as AccountRetentionService
  participant Ref as SessionReferenceChecker（預設 NoSessionReferences）
  participant Repo as RetentionRepository
  participant DB as 資料庫
  T->>Svc: purge_login_sessions()
  loop 每一批，直到選不到或時間預算 240 秒用完
    Svc->>Repo: ended_session_batch(..., 500)
    Repo->>DB: SELECT id ...
    DB-->>Repo: ids
    Svc->>Ref: referenced(db, ids)
    Ref-->>Svc: 空集合
    Svc->>Repo: delete_sessions(ids)
    Repo->>DB: DELETE account_refresh_token WHERE session_id IN ids
    Repo->>DB: DELETE account_session WHERE id IN ids
    Svc->>DB: commit
  end
  alt 某一批 DELETE 被 FK RESTRICT 拒絕（有引用卻沒接上判定）
    Svc->>DB: rollback
    Svc-->>T: IntegrityError 往上丟
    Note over T: dailyJob=purge_login_sessions outcome=failed excType=…，已 commit 的批次保留
  end
  Svc-->>T: RetentionOutcome(removed=n, complete=True)
```

### Scenario: 滿 13 個月但被引用只清個資

01-05-S41。目前沒有標記作業，以測試替身注入 `SessionReferenceChecker` 回「被引用」來驗（採用建議 #5）。

```mermaid
sequenceDiagram
  participant T as purge_login_sessions（task 或測試直接建構 service）
  participant Svc as AccountRetentionService
  participant Ref as SessionReferenceChecker（測試替身）
  participant Repo as RetentionRepository
  participant DB as 資料庫
  T->>Svc: purge_login_sessions()
  Svc->>Repo: ended_session_batch(...)
  Repo-->>Svc: [A, B]
  Svc->>Ref: referenced(db, [A, B])
  Ref-->>Svc: {A}
  Svc->>Repo: delete_sessions([B])
  Repo->>DB: DELETE token 與 session B
  Svc->>Repo: scrub_source_info([A])
  Repo->>DB: UPDATE account_session SET source_info = NULL WHERE id IN (A) AND source_info IS NOT NULL
  Note over DB: A 的 started_at、logged_out_at、revoked_at、user_id 不動
  Svc->>DB: commit
  Note over Svc,DB: 下一批不會再選到 A（source_info 已是 NULL），重跑冪等
  Svc-->>T: RetentionOutcome(removed=1, scrubbed=1)
```

### Scenario: 清掉個資後耗時照樣算得出來

01-05-S42。本單只能保證「耗時需要的欄位仍在、沒有『紀錄已清除』這種狀態」；「查看耗時」這個 When 屬標記工作區，本單登記 `partial` 並把剩下的部分移交 04-02 的 issue（採用建議 #5）。下圖止於清除後的資料狀態，耗時的查詢由 04 的 change 畫。

```mermaid
sequenceDiagram
  participant Svc as AccountRetentionService
  participant Repo as RetentionRepository
  participant DB as 資料庫
  Note over Svc,DB: 前提：一段有明確登出的登入狀態，結束滿 13 個月且被引用
  Svc->>Repo: scrub_source_info([id])
  Repo->>DB: UPDATE account_session SET source_info = NULL
  Svc->>DB: commit
  Note over DB: 保留 started_at、logged_out_at、revoked_at、user_id，表上沒有任何狀態欄被改
  Note over Svc,DB: 04-02 的耗時以 started_at 與 logged_out_at 為來源，照樣算得出來（移交 04-02 驗收）
```

### Scenario: 清掉個資不讓登入狀態復活

01-05-S43。拿已清過個資、已失效的登入狀態去操作，兩條路都拒絕。

```mermaid
sequenceDiagram
  participant C as Client
  participant G as get_current_principal
  participant PL as AccountPrincipalLoader
  participant RR as create_session_refresh
  participant S as SessionService
  participant DB as 資料庫
  alt 帶 access token 操作任何需要登入的端點
    C->>G: 請求（access cookie）
    G->>PL: load(claims, db)
    PL->>DB: SELECT account_session JOIN users
    DB-->>PL: revoked_at 不為空（source_info 已是 NULL）
    PL-->>G: AuthenticationRequiredError
    G-->>C: 401 AUTH_REQUIRED
  else 拿 refresh cookie 延續
    C->>RR: POST /api/v1/session-refreshes
    RR->>S: refresh(raw, now)
    S->>DB: SELECT token JOIN session JOIN users
    alt token 已被每日清除刪掉
      DB-->>S: 查無
    else token 還在
      DB-->>S: session.revoked_at 不為空
    end
    S-->>RR: SessionInvalidError（不寫任何欄位，logged_out_at 不變）
    RR-->>C: 401 ACCOUNT_SESSION_INVALID，清 cookie
  end
```

### Scenario: 超過期限最多多留一天

01-05-S44。依裁定，「最多多留一天」以清除正常跑完為前提；驗收以「單次觸發清掉當天到期的紀錄」為準。

```mermaid
sequenceDiagram
  participant Beat as scheduler（本機與 e2e 是 run_daily_jobs）
  participant Q as Redis（broker /0）
  participant T as purge_login_sessions
  participant Svc as AccountRetentionService
  participant DB as 資料庫
  participant Log as log
  Note over Beat,DB: 前一次執行時，這一列結束未滿 13 個月（差不到一天）
  Beat->>Q: 每天 DAILY_JOBS_UTC_TIME 送出一次
  Q->>T: worker 取出
  T->>Svc: purge_login_sessions()
  Svc->>DB: 選出結束時刻 <= months_before(now, 13) 的列（含剛好滿 13 個月那一列）
  Svc->>DB: 刪除或清個資，逐批 commit
  alt 在 240 秒的預算內選不到下一批
    Svc-->>T: complete=True
  else 預算用完還有剩
    Svc-->>T: complete=False（剩下的隔天接著做，見技術待決 T5）
  end
  T->>Log: accountRetention=login_sessions removed=… scrubbed=… batches=… complete=…
  Note over Log: install_daily_job_log 另寫 dailyJob=purge_login_sessions outcome=succeeded durationMs=…
```

### Scenario: 已結束登入狀態的延續憑證、過期的註冊申請與舊的重設申請每天清除

由採用建議 #7 而來，沒有規格驗收列（字典 §待決 第 1、4、5 列）；建議 `planner` 在 spec delta 為三支工作各寫一個 Scenario，以 Requirement 層驗證。三支形狀相同，畫在一張。

```mermaid
sequenceDiagram
  participant T as 三支 task 之一
  participant Svc as AccountRetentionService
  participant Repo as RetentionRepository
  participant DB as 資料庫
  participant Log as log
  alt purge_refresh_tokens
    T->>Svc: purge_refresh_tokens()
    loop 每批 500 列，直到刪不到或預算用完
      Svc->>Repo: delete_tokens_of_ended_sessions(now 減 90 天減 1 天, now 減 7 天減 1 天, 500)
      Repo->>DB: DELETE account_refresh_token WHERE id IN（SELECT t.id JOIN account_session s WHERE s.revoked_at IS NOT NULL OR s.started_at <= ? OR s.last_seen_at <= ? LIMIT 500）
      Svc->>DB: commit
    end
  else purge_registration_requests
    T->>Svc: purge_registration_requests()
    Svc->>Repo: delete_registration_requests(RegistrationPolicy.purge_before(now), 500)
    Repo->>DB: DELETE WHERE id IN（SELECT id WHERE expires_at < ? LIMIT 500），逐批 commit
  else purge_password_reset_requests
    T->>Svc: purge_password_reset_requests()
    Svc->>Repo: delete_password_reset_requests(PasswordResetPolicy.window_start(now), 500)
    Repo->>DB: DELETE WHERE id IN（SELECT id WHERE created_at <= ? LIMIT 500），逐批 commit
  end
  Svc-->>T: RetentionOutcome
  T->>Log: accountRetention=<種類> removed=… batches=… complete=…
```

- 進行中登入狀態的 refresh token 一律不動（疑似盜用的偵測要靠它們）
- 註冊申請與重設申請的條件與請求內順手清除用同一個 `purge_statements.py`，兩處不會各說各話；請求內的順手清除保留不動

### 權限檢查點

- 登入端點仍是公開端點（未登入就能呼叫）；鎖定不新增任何角色或權限鍵，沒有超出 PRD §權限矩陣
- 每日工作不經 API，任何角色都無法觸發或查看（`daily-scheduler` 的既有 Requirement）；只有能在主機或容器下指令的部署者能以 `run_daily_jobs` 提前執行
- 沒有新增讓任何角色查看或清除登入狀態紀錄、解除鎖定的操作（01-05 Q5；system-analysis §角色與權限）
- 測試集答案隔離：本 change 不碰任務、資料集或答案表；`429` 回應只有錯誤外層，沒有答案或測試集辨識資訊。無風險

## 常駐文件異動

以下兩份常駐文件依規則要在規劃階段先改，但**本次派工限定只寫 change 目錄**，寫入被擋下，所以**尚未修改**。內容已在下表定好，由主 session 決定由誰、何時寫入（見 §技術待決 T8）；`design-reviewer` 核對時以本節為準。

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`

| 節                         | 異動 | 摘要                                                                                                                                                                                                                                  |
| :------------------------- | :--- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| §模組一覽                  | 修改 | `account` 列的契約欄加上本 change 的 capability（名稱由 `planner` 定）                                                                                                                                                                |
| §account（開頭兩段）       | 修改 | 拿掉「登入失敗鎖定還沒有、插入點在…」；改寫成鎖定已接上（10 次、30 分鐘、正確密碼也擋、Redis `/2`、連不上時放行並記 `WARNING`、Google 不經過），以及四支每日清除工作                                                                  |
| §account 分層表            | 修改 | Repository 改成 `repository/` 套件（加 `RetentionRepository`、`RedisLoginFailureStore`、`purge_statements.py`）；新增 Tasks 列（`tasks.py` 四支每日工作）                                                                             |
| §account `service/` 檔案表 | 修改 | `login.py` 列加鎖定依賴；新增 `lockout.py`、`retention.py` 兩列；`errors.py` 改成十一個錯誤，加 `LoginLockedError`（`429`）                                                                                                           |
| §account 分層與類別        | 修改 | Class 圖加 `LoginLockoutService`、`LoginFailureStore`、`RedisLoginFailureStore`、`AccountRetentionService`、`RetentionRepository`、`SessionReferenceChecker`、`AccountRetentionTasks` 與連線；`PasswordLoginService` 簽章加 `lockout` |
| §account 主要情境          | 修改 | 「登入成功進入儀表板」在正規化之後加 `admit()`、commit 之後加 `succeeded()`；新增兩張主要情境：「登入連續失敗十次被擋」與「每日清除到期的登入狀態紀錄」（取本文同名兩張的精簡版）                                                     |
| §目錄                      | 修改 | `tests/support/` 加 `lockout.py`                                                                                                                                                                                                      |
| §`core/` 各模組            | 修改 | `config.py` 加 `sync_database_url()`、`lockout_redis_url()`；`db.py` 加 `create_sync_engine`、`open_worker_session`；`tokens.py` 改成四把用途金鑰（加 `lockout`）                                                                     |
| §app factory 與 lifespan   | 修改 | 步驟 1b 改成四把金鑰；lifespan 段加 `app.state.login_failure_store` 的建立與 `aclose()`                                                                                                                                               |
| §log 安全規則              | 修改 | 加兩列：`loginLockout=unavailable step=… excType=…` 不含 Email、位址、鍵與 Redis 位址；`accountRetention=… removed scrubbed batches complete` 只有計數，不含識別碼                                                                    |
| §設定                      | 修改 | `REDIS_URL` 列的「`/2` 留給快取」改成「`/2` 給登入失敗計數（`lockout_redis_url()`）」                                                                                                                                                 |
| §資料庫雙層                | 修改 | session 列加 worker 的同步 session（`open_worker_session`）；兩層 engine 的摺疊區塊加同步 URL 與 `psycopg2`                                                                                                                           |
| §每日排程                  | 修改 | 層表加一列「業務的每日工作」：`account` 的四支，名稱與 task                                                                                                                                                                           |
| §新增業務模組的檢查清單    | 修改 | 「要每天跑的工作」那一項加：要讀寫資料庫時以 `open_worker_session` 開同步 session、每批自己 commit                                                                                                                                    |
| §測試輔助                  | 修改 | 加 `support/lockout.py`（`FakeLoginFailureStore`）                                                                                                                                                                                    |
| §已知限制                  | 修改 | 刪「登入失敗鎖定」列；刪「worker 的同步資料庫連線」列；新增「Lite 層沒有 Redis 時鎖定不生效」「計數在 Redis 重啟時歸零、未滿 10 次的鍵沒有 TTL」「引用登入狀態的判定只有預設實作，04 的 change 接上」三列                             |
| §決策紀錄                  | 新增 | 一列：鎖定、四支每日清除、worker 同步 session、`TokenKeys.lockout`（規劃，待實作後校正）                                                                                                                                              |

- 常駐文件：`docs/diagrams/architecture/data-table-dictionary.mdx`（只改「保留」列與 §待決，不動欄位；ER 不受影響）

| 節                                          | 異動 | 摘要                                                                                              |
| :------------------------------------------ | :--- | :------------------------------------------------------------------------------------------------ |
| `account_session` 的「保留」                | 修改 | 寫明結束時刻是 `revoked_at` 與兩條期限中最早的那一刻；清除由每日工作執行                          |
| `account_refresh_token` 的「保留」          | 修改 | 去掉「提案」與「排程未定」：所屬登入狀態已撤銷即刪，自然到期者過了結束時刻 1 天再刪；每日工作執行 |
| `account_registration_request` 的「保留」   | 修改 | 去掉「全域排程見待決」：過期滿保留期（30 分鐘）由每日工作刪除，送出時順手清除照舊                 |
| `account_password_reset_request` 的「保留」 | 修改 | 同上：超過一小時由每日工作刪除，申請時順手清除照舊                                                |
| §待決 第 1、4、5 列                         | 刪除 | 三列都已決                                                                                        |
| §決策紀錄                                   | 新增 | 一列：三種暫存紀錄登記每日清除，refresh token 在所屬登入狀態結束後即可清                          |

`error-codes.mdx` 與 `endpoint-authorization.mdx` 的異動（新錯誤碼 `ACCOUNT_LOGIN_LOCKED`、`createSession` 多回 `429`）屬 `api-contract.md`，不在本文。

## 資料模型異動

本次無資料模型異動：沒有新表、新欄位、新索引或約束，也沒有 Alembic migration。清除只用既有欄位（`revoked_at`、`started_at`、`last_seen_at`、`source_info`、`expires_at`、`created_at`）；字典只改「保留」的文字與 §待決（見上一節），`database-schema.er.json` 不變，`pnpm check:er` 在本 worktree 執行通過（2026-11-30）。

清除的查詢在兩種資料庫的差異：

| 項目                  | SQLite                                                    | PostgreSQL    | 處理                                                               |
| :-------------------- | :-------------------------------------------------------- | :------------ | :----------------------------------------------------------------- |
| 時間比較              | `UtcDateTime` 存成固定格式的 UTC 文字，文字比較即時間順序 | `timestamptz` | 條件一律是「欄位 對 參數」，不在 SQL 做日期運算，兩邊行為相同      |
| `DELETE … LIMIT`      | 預設編譯不支援                                            | 不支援        | 一律寫成 `DELETE … WHERE id IN (SELECT id … ORDER BY id LIMIT :n)` |
| 刪 session 時的 token | `PRAGMA foreign_keys=ON` 才會 CASCADE                     | CASCADE       | 不依賴 CASCADE：同一筆交易先刪 token 再刪 session                  |
| 並發                  | 整個檔案一把寫鎖；`sqlite3` 預設等 5 秒                   | 列鎖          | 每批 500 列、各自 commit，寫鎖只佔一小段時間                       |

## 部署與設定

- 不新增環境變數：鎖定沿用 `REDIS_URL`（`/2`），worker 的同步連線沿用 `DATABASE_URL`／`SQLITE_PATH`
- 兩層 Compose 的 `backend` 已依賴健康的 `redis`，`worker` 已有資料庫設定；不必改編排檔
- `pnpm run dev` 與 e2e 不起 Redis：鎖定永遠走「計數服務無法使用」那條路（放行並記 `WARNING`），每日工作只能以 `run_daily_jobs` 手動觸發；兩者都寫進 `backend-modules.mdx` §已知限制
- 新依賴 `psycopg2-binary` 以 `uv add` 加入，`uv.lock` 一起更新

## 測試

| 層          | 檔案（建議）                                            | 驗什麼                                                                                                                                                                                                                                                                                                                                                                            | 對應                                        |
| :---------- | :------------------------------------------------------ | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------ |
| unit        | `tests/unit/test_login_lockout_service.py`              | 以 `FakeLoginFailureStore` 驗：第 1～10 次放行、第 11 次 `LoginLockedError`；第 10 次正確密碼後歸零；30 分鐘後（假時鐘推進）從 0 算；被擋那一次不延長；store 不可用時放行、`counted=False`、`WARNING` 行不含 Email 與位址；鍵是 HMAC，不含 Email 原文                                                                                                                             | S45、01-01-S46、裁定                        |
| unit        | `tests/unit/test_login_lockout_policy.py`               | 不合理的參數丟 `ValueError`                                                                                                                                                                                                                                                                                                                                                       | —                                           |
| integration | `tests/integration/test_login_lockout.py`               | 經 `POST /api/v1/sessions`：已註冊與未註冊 Email 各試 10 次後第 11 次都回同一個 `429` 與同一句；正確密碼被擋；鎖住時不查資料庫（以查詢計數或替身斷言）；Google 登入照常；兩個 SQLite／PostgreSQL 回合都跑                                                                                                                                                                         | `01-05-S45`、`01-01-S46` 標籤               |
| integration | `tests/integration/test_login_failure_store_redis.py`   | 對真的 Redis 驗 Lua 腳本：並發 20 次只放行 10 次、第 10 次設 TTL 1800、未滿 10 沒有 TTL、`clear` 刪鍵、連不上時丟 `LoginFailureStoreUnavailable`                                                                                                                                                                                                                                  | 見 §技術待決 T4                             |
| unit        | `tests/unit/test_retention_policy.py`                   | `months_before` 的月底情況（3/31、閏年 2/29、1/31 往前 13 個月）；條件的三個截止點                                                                                                                                                                                                                                                                                                | S44 邊界                                    |
| integration | `tests/integration/test_account_retention.py`           | 以同步 session 對兩種資料庫：結束 11 個月不動（S39）；滿 13 個月沒引用整筆刪、token 一起刪（S40）；替身回「被引用」只清 `source_info`、其餘四欄不變（S41、S42 的資料面）；清過的列拿去延續與操作都被拒、`logged_out_at` 不變（S43）；剛好滿 13 個月那一列在一次執行中被清（S44）；重跑結果相同（冪等）；`batch_size=2` 時分多批、預算用完 `complete=False` 且已 commit 的批次保留 | `01-05-S39`～`S44` 標籤（S42 標 `partial`） |
| integration | `tests/integration/test_account_retention_temporary.py` | refresh token：已撤銷即刪、自然到期過 1 天才刪、進行中不刪；註冊申請與重設申請照既有政策刪；冪等                                                                                                                                                                                                                                                                                  | 字典 §待決 1、4、5                          |
| unit        | `tests/unit/test_worker_assembly.py`（既有，擴充）      | 四支新工作登記在 `DAILY_JOBS`、task 已註冊、`ignore_result=True`                                                                                                                                                                                                                                                                                                                  | daily-scheduler 契約                        |
| unit        | `tests/unit/test_worker_db.py`                          | `sync_database_url()` 的兩層改寫；`open_worker_session` 例外時 rollback、關閉並 dispose；SQLite 連線開了 `foreign_keys`                                                                                                                                                                                                                                                           | B3                                          |
| unit        | `tests/unit/test_runtime_dependencies.py`（既有，擴充） | `psycopg2-binary` 在執行期依賴閉包                                                                                                                                                                                                                                                                                                                                                | —                                           |
| 補標        | 既有測試                                                | 01-05-S22（`test_two_tabs_refreshing_together_share_one_session`）、S03、S04、S05、S10、S29、S30、S33、S35、S32 補 ID 標籤並確認 Then 全部驗到；只改測試，不改行為                                                                                                                                                                                                                | 採用建議 #6                                 |

既有登入測試的 app fixture 要放進 `FakeLoginFailureStore`（預設可用），否則每次登入都會去連本機 Redis、寫 `WARNING`。

## 技術待決問題

| #   | 問題                                                                                                                                                                                                                                                                                                                                                                                               | 建議                                                                                                                                                                                                                                                                     | 影響                                                                                                                                                          |
| :-- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| T1  | **worker 的同步資料庫連線是共用基礎設施，是否要依 `AGENTS.md` Size gate 的「Shared infrastructure first」拆成獨立 issue？** 它還不存在、之後的稽核保留、匿名化、評分都會用到；`AGENTS.md` 寫「會引入這種基礎設施的功能 issue，不論大小都要拆」，而 `backend-modules.mdx` §已知限制寫「第一個讀寫資料庫的 task 的 change」引入。兩份文件說法不同，依 `AGENTS.md` 的優先順序應拆，但這是維護者的決定 | 依 `AGENTS.md` 拆出一張 `[Feature]` 只做 `sync_database_url`、`create_sync_engine`、`open_worker_session`、`psycopg2-binary` 與測試，排在本單之前（blocked-by）；本單的鎖定部分不依賴它，可以先做。若維護者裁定留在本單，本文的設計不變                                  | 拆：`tasks.md` 的清除工作等新 issue 合併；roadmap §排序依據 要同步。不拆：本單多一組基礎設施工作                                                              |
| T2  | 鎖定回應的 HTTP 狀態與是否帶 `Retry-After`                                                                                                                                                                                                                                                                                                                                                         | `429`、`ACCOUNT_LOGIN_LOCKED`；不帶 `Retry-After`（文案固定寫 30 分鐘，帶剩餘秒數沒有使用者需要的資訊）。由 `api-contract.md` 定案                                                                                                                                       | `api-contract.md`、`error-codes.mdx`、前端 `noticeForSignInError` 要把這個碼對到鎖定文案（現在非 `ACCOUNT_INVALID_CREDENTIALS` 一律顯示「平台暫時沒有回應」） |
| T3  | 未滿 10 次的計數鍵沒有 TTL（裁定「失敗之間不另設時間窗」），任何人都能以大量不同 Email 在 Redis 留下永不過期的小鍵；Redis 不掛 volume，重啟才清空                                                                                                                                                                                                                                                  | 照裁定不設 TTL；在 §已知限制 記下這個代價。若維護者要上限，可加一個與規則無關的長 TTL（例：30 天），但那等於一個很長的時間窗，需要維護者同意                                                                                                                             | 不設：Redis 記憶體隨嘗試的 Email 種類成長。設：規格的「連續」在 30 天後歸零                                                                                   |
| T4  | CI 的後端 job 沒有 Redis 服務，Lua 腳本只能在有 Redis 的地方驗                                                                                                                                                                                                                                                                                                                                     | `backend-postgres` job 加 `redis:7-alpine` service 並設 `TEST_REDIS_URL`；`test_login_failure_store_redis.py` 在沒設 `TEST_REDIS_URL` 時跳過，但設了 `CI=true` 卻連不上時失敗（不默默跳過）                                                                              | `.github/workflows/ci.yml` 多一個 service；本機沒有 Redis 時這個檔案跳過                                                                                      |
| T5  | 「最多多留一天」以清除正常跑完為前提（裁定）。估算：一批 500 列、預算 240 秒，在本期資料量（帳號數百、每人每天數次登入）下一天到期的列遠少於一批                                                                                                                                                                                                                                                   | 不另做保證；`complete=false` 寫進 log，連續多天出現代表要調批次或錯開時刻                                                                                                                                                                                                | 無需改 ADR-008 D11；本單的四支都是短工作，不算進「長的每日工作超過兩支」                                                                                      |
| T6  | `SessionReferenceChecker` 的實作與接線                                                                                                                                                                                                                                                                                                                                                             | 04-02（工時區間）與歷程事件的 change 實作它：查自己的表、回傳被引用的 `session_id`；接線放在 `app/worker.py` 的組裝或 `tasks.py` 的建構處，屆時由那個 change 的 `sd` 決定，並在 `backend-modules.mdx` §預期的跨模組呼叫 記一條。在那之前，FK `RESTRICT` 讓漏接時大聲失敗 | 04 的 change 多一項工作；本單在 `scenario-ledger.json` 把 S42 記 `partial` 並指向 04-02 的 issue                                                              |
| T7  | 每日工作 log 的 `removed`、`scrubbed`、`batches` 欄位是否符合 B9「每日工作」例外（只留工作名稱、結果、耗時、次數與例外型別）                                                                                                                                                                                                                                                                       | 這三個是數量、不含識別碼與個資，視為「次數」；若審查認為超出，改成只寫 `complete`                                                                                                                                                                                        | `tasks.py` 的 log 行                                                                                                                                          |
| T8  | 常駐文件尚未修改（見 §常駐文件異動）：規則要求 `sd` 規劃時先改 `backend-modules.mdx`，字典的保留列也應同步，但本次派工限定只寫 change 目錄                                                                                                                                                                                                                                                         | 主 session 授權 `sd` 依 §常駐文件異動 的兩張表寫入，或排進 `tasks.md` 的文件組；`design-reviewer` 核對時兩份文件要與本文一致                                                                                                                                             | 規劃審閱前要解決，否則常駐文件與設計不一致                                                                                                                    |
| T9  | `pnpm run dev` 沒有 Redis 時每次登入都寫一行 `WARNING`                                                                                                                                                                                                                                                                                                                                             | 接受（本機開發），寫進 §已知限制；不為此加開關                                                                                                                                                                                                                           | 本機 log 較吵                                                                                                                                                 |

## 給 `planner` 的提示

- spec delta：鎖定放進 `account-login`（或新的 `login-lockout` capability）；保留與清除、三種暫存紀錄的每日清除放進 `login-session` 或新的 capability；`planner` 決定名稱，`backend-modules.mdx` 的模組一覽跟著寫
- 沒有規格驗收列、由裁定而來的三個行為（成功歸零、計數服務不可用時放行、三種暫存紀錄的每日清除）要在 spec delta 各有 Scenario，名稱建議見上方各圖
- `tasks.md` 的分組建議：worker 同步 session（若 T1 不拆）→ repository 拆套件與 `purge_statements.py` → 鎖定（store、service、錯誤碼、i18n、lifespan、`TokenKeys.lockout`）→ 清除（service、repository、tasks、`DAILY_JOBS`）→ 補標 → 常駐文件（若 T8 排進 tasks）
- 01-05-S22 與鎖定文案的 `spec-writing` 改寫要在寫 spec delta 之前完成（system-analysis 待決 #1、#3 (a)）
