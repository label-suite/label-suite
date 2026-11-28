# System Design

本份是 change `reset-password`（Issue #724，規格 01-03 用一次性連結設定密碼）的後端技術藍圖。脈絡基準是 `system-analysis.md`；端點的欄位、錯誤碼與權限細節在 `api-contract.md`，本份不重寫。畫面與前端路由屬 `ui-design.md`。

照定案寫、不再列成待決的三件事：模組內分層（本次全部落在 `app/modules/account/`）、成功回應包一層 envelope、路徑前綴 `/api/v1`。

**待決問題的狀態。** system-analysis 的待決 #1–#20 還沒經過 clarification；本份依主 session 的指示，以 SA 的建議當**暫用值**設計，每一項落在哪裡、改了會動到什麼，見 [§待決問題怎麼落在設計上](#待決問題怎麼落在設計上)。本份另外找出的技術問題編為 T1–T16，見 [§技術待決問題](#技術待決問題)，每題都附建議。`ui-design.md` 的 UQ-1（連結用途標記）與 UQ-8（申請頁的 `422`）在本份與 `api-contract.md` 定下做法，見 T7、T3。

## 分層與類別

### 骨架

三個端點，各自一筆交易：

1. **申請重設**（`POST /api/v1/password-reset-requests`，`createPasswordResetRequest`）：正規化 Email → 清掉超過一小時的申請紀錄 → 查帳號 → 計次 → 寫一列申請紀錄 →（帳號存在、啟用且未匿名化時）作廢這個帳號所有可用的連結、寫一條 `reset` 連結 → commit → `202`。**信在回應送出之後才排入**（T1），所以有帳號與沒有帳號的回應位元組相同，耗時也不含寄信
2. **開啟時檢查連結**（`POST /api/v1/password-link-checks`，`createPasswordLinkCheck`）：只讀，不消耗連結（SA #19）。能用回 `200` 與連結用途，不能用回 `400 ACCOUNT_LINK_UNUSABLE`
3. **用連結設定密碼**（`POST /api/v1/password-link-redemptions`，`createPasswordLinkRedemption`）：先雜湊新密碼 → 條件式 `UPDATE` 使用連結 → 確認帳號 → 寫新密碼、`credential_version` 加一 → 作廢這個帳號其餘的連結 → 撤銷全部登入狀態 → commit → `200`。重設與受邀兩種用途走同一段

受邀者的連結**由 #728 產生與寄出**（SA #14 暫用值）；本次只做點開連結之後的全部。測試以測試資料直接寫入 `invite` 列（T8）。

### 目錄

全部在既有的 `account` 模組，不新增業務模組（tag 仍是 `account`）；`core` 只改 CSRF 放行清單。

| 路徑                                                       | 異動         | 內容                                                                                                                                                                                                                                    |
| :--------------------------------------------------------- | :----------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `app/modules/account/router.py`                            | 修改         | 加 `create_password_reset_request`（`202`，注入 `BackgroundTasks`）、`create_password_link_check`（`200`）、`create_password_link_redemption`（`200`）                                                                                  |
| `app/modules/account/schemas.py`                           | 修改         | 加 `PasswordResetRequest`、`PasswordResetAcceptedData`、`PasswordLinkCheckRequest`、`PasswordLinkCheckData`、`PasswordLinkRedemptionRequest`、`PasswordLinkRedemptionData`；用途型別 `PasswordLinkPurpose = Literal["reset", "invite"]` |
| `app/modules/account/service/password_reset.py`            | 新增         | `PasswordResetService`、`PasswordResetPolicy`、`PendingResetMail`、`ResetRequestOutcome`、依賴工廠 `get_password_reset_service`                                                                                                         |
| `app/modules/account/service/password_reset_mail.py`       | 新增         | `PasswordResetMailComposer`：組重設密碼信與信中連結；只組內容                                                                                                                                                                           |
| `app/modules/account/service/password_link.py`             | 新增         | `PasswordLinkService`、依賴工廠 `get_password_link_service`                                                                                                                                                                             |
| `app/modules/account/service/__init__.py`                  | 修改         | re-export 上述公開名稱                                                                                                                                                                                                                  |
| `app/modules/account/service/errors.py`                    | 修改         | 只改 `LinkUnusableError` 的 docstring（設定密碼連結共用）；**不新增錯誤**                                                                                                                                                               |
| `app/modules/account/repository.py`                        | 修改         | 加 `PasswordTokenRepository`、`PasswordResetRequestRepository`                                                                                                                                                                          |
| `app/modules/account/models.py`                            | 修改         | 加 `AccountPasswordToken`、`AccountPasswordResetRequest`                                                                                                                                                                                |
| `app/core/csrf.py`                                         | 修改         | `CSRF_EXEMPT_OPERATIONS` 加 `("POST", "/api/v1/password-link-checks")`、`("POST", "/api/v1/password-link-redemptions")`（T5）                                                                                                           |
| `alembic/versions/<rev>_create_account_password_tables.py` | 新增         | 建 `account_password_token`、`account_password_reset_request`，見 [§資料模型異動](#資料模型異動)                                                                                                                                        |
| `e2e/shared/account_db.py`                                 | 修改（測試） | 加 `invite` 指令：建一個沒有本地密碼的帳號並寫一列 `invite` 連結，輸出權杖原文；加 `expire-link`：把某帳號的連結移到過期。docstring 的「never mints a token」改寫（T8）                                                                 |

`app/i18n/*/messages.json` **不改**：沒有新的錯誤碼，`account.link_unusable` 沿用。

### 元件清單

| 元件                                                  | 層                | 職責                                                                                                                                                                                  |
| :---------------------------------------------------- | :---------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `create_password_reset_request`                       | Router            | 呼叫 `PasswordResetService.request`，把回傳的 `pending`（可能是 `None`）**一律**交給 `BackgroundTasks.add_task(service.deliver, pending)`，回 `202` 與 envelope。不讀登入身分         |
| `create_password_link_check`                          | Router            | 呼叫 `PasswordLinkService.check`，回 `200` 與 envelope                                                                                                                                |
| `create_password_link_redemption`                     | Router            | 呼叫 `PasswordLinkService.redeem`，回 `200` 與 envelope；不發也不清 cookie（T9）                                                                                                      |
| `PasswordResetService.request`                        | Service           | 申請的整條路；擁有交易；不排信，回 `ResetRequestOutcome(data, pending)`                                                                                                               |
| `PasswordResetService.deliver`                        | Service           | 回應送出後執行：組信、`enqueue`；`NOT_CONFIGURED` 時 `record_unsent_link("password_reset", link)`；`MailQueueUnavailableError` 只記警告。不碰資料庫、不丟例外                         |
| `PasswordResetPolicy`                                 | Service（值物件） | 重設連結有效期 30 分鐘、每小時 5 次（SA #6、#7 暫用值）；`expires_at(now)`、`window_start(now)`                                                                                       |
| `PendingResetMail`                                    | Service（值物件） | 收件者（正規化後的 Email）與權杖原文；只活在記憶體，不進資料庫、不進紀錄                                                                                                              |
| `PasswordResetMailComposer`                           | Service           | 組重設密碼信（中英雙語、`kind="password_reset"`，SA #8 暫用值）；`link_for(raw)` = `{PUBLIC_BASE_URL}/account/reset-password#token=<raw>`，`PUBLIC_BASE_URL` 沒設時只有路徑（SA #12） |
| `PasswordLinkService.check`                           | Service           | 只讀判斷連結能不能用；不 commit                                                                                                                                                       |
| `PasswordLinkService.redeem`                          | Service           | 設定密碼的整條路；擁有交易；呼叫 `SessionService.revoke_all`（不 commit）後自己 commit                                                                                                |
| `PasswordTokenRepository`                             | Repository        | 只查與寫，不 commit；「使用」是單一條件式 `UPDATE`；「作廢」不看 `expires_at`（過期但未用的列仍佔部分唯一索引）                                                                       |
| `PasswordResetRequestRepository`                      | Repository        | 計次 `COUNT`、清除 `DELETE`、新增；不 commit                                                                                                                                          |
| `UserRepository`                                      | Repository        | 沿用 `get_by_email`                                                                                                                                                                   |
| `SessionService`                                      | Service           | 沿用 `revoke_all`（Google 自動連結已在用）                                                                                                                                            |
| `MailService.enqueue`、`record_unsent_link`           | 入口 `app/mail`   | 沿用                                                                                                                                                                                  |
| `PasswordHasher`                                      | core              | 沿用 `hash`                                                                                                                                                                           |
| `may_sign_in`                                         | Service（函式）   | 沿用：啟用且未匿名化（SA #2、#17）                                                                                                                                                    |
| `AccountPasswordToken`、`AccountPasswordResetRequest` | Model             | 兩張新表                                                                                                                                                                              |

### Class Diagram

Model 只畫屬性；表間關聯以 ER 為準。既有類別只畫本次用到的方法。

```mermaid
classDiagram
  direction LR
  class AccountRouter {
    <<router>>
    +create_password_reset_request(request, background BackgroundTasks, body PasswordResetRequest, service PasswordResetService) ApiResponse~PasswordResetAcceptedData~
    +create_password_link_check(request, body PasswordLinkCheckRequest, service PasswordLinkService) ApiResponse~PasswordLinkCheckData~
    +create_password_link_redemption(request, body PasswordLinkRedemptionRequest, service PasswordLinkService) ApiResponse~PasswordLinkRedemptionData~
  }
  class PasswordResetService {
    <<service>>
    -_db AsyncSession
    -_policy PasswordResetPolicy
    +request(email str, now datetime) ResetRequestOutcome
    +deliver(pending PendingResetMail | None) None
  }
  class ResetRequestOutcome {
    <<value object>>
    +data PasswordResetAcceptedData
    +pending PendingResetMail | None
  }
  class PendingResetMail {
    <<value object>>
    +to str
    +raw_token str
  }
  class PasswordResetPolicy {
    <<value object>>
    +link_ttl timedelta
    +max_per_window int
    +window timedelta
    +expires_at(now datetime) datetime
    +window_start(now datetime) datetime
  }
  class PasswordResetMailComposer {
    <<service>>
    -_public_base_url str | None
    +link_for(raw_token str) str
    +reset(to str, link str) MailMessage
  }
  class PasswordLinkService {
    <<service>>
    -_db AsyncSession
    +check(raw_token str, now datetime) PasswordLinkCheckData
    +redeem(raw_token str, password str, now datetime) PasswordLinkRedemptionData
  }
  class PasswordTokenRepository {
    <<repository>>
    +add(row AccountPasswordToken) None
    +get_with_user(token_hash str) tuple~AccountPasswordToken, User~ | None
    +use_if_usable(token_id UUID, now datetime) bool
    +invalidate_open_for_user(user_id UUID, now datetime) int
  }
  class PasswordResetRequestRepository {
    <<repository>>
    +add(row AccountPasswordResetRequest) None
    +count_since(normalized_email str, since datetime) int
    +purge_before(before datetime) int
  }
  class UserRepository {
    <<repository>>
    +get_by_email(normalized str) User | None
  }
  class SessionService {
    <<service>>
    +revoke_all(user_id UUID, now datetime) int
  }
  class MailService {
    <<entry app/mail>>
    +enqueue(message MailMessage) MailDispatch
  }
  class record_unsent_link {
    <<entry app/mail>>
    +record_unsent_link(kind str, link str) None
  }
  class PasswordHasher {
    <<core>>
    +hash(raw str) str
  }
  class AccountPasswordToken {
    <<model>>
    +id UUID
    +user_id UUID
    +purpose str
    +token_hash str
    +expires_at datetime
    +used_at datetime | None
    +invalidated_at datetime | None
    +created_at datetime
  }
  class AccountPasswordResetRequest {
    <<model>>
    +id UUID
    +email str
    +created_at datetime
  }
  class PasswordResetRequest {
    <<schema request>>
    +email str
  }
  class PasswordResetAcceptedData {
    <<schema response>>
  }
  class PasswordLinkCheckRequest {
    <<schema request>>
    +token str
  }
  class PasswordLinkCheckData {
    <<schema response>>
    +purpose PasswordLinkPurpose
  }
  class PasswordLinkRedemptionRequest {
    <<schema request>>
    +token str
    +password str
  }
  class PasswordLinkRedemptionData {
    <<schema response>>
    +purpose PasswordLinkPurpose
  }
  AccountRouter --> PasswordResetService : Depends
  AccountRouter --> PasswordLinkService : Depends
  PasswordResetService --> PasswordResetPolicy
  PasswordResetService --> PasswordResetRequestRepository
  PasswordResetService --> PasswordTokenRepository
  PasswordResetService --> UserRepository
  PasswordResetService --> PasswordResetMailComposer
  PasswordResetService --> MailService
  PasswordResetService --> record_unsent_link
  PasswordResetService ..> ResetRequestOutcome
  ResetRequestOutcome --> PendingResetMail
  PasswordLinkService --> PasswordTokenRepository
  PasswordLinkService --> SessionService
  PasswordLinkService --> PasswordHasher
  PasswordTokenRepository --> AccountPasswordToken
  PasswordResetRequestRepository --> AccountPasswordResetRequest
  AccountRouter ..> PasswordResetRequest
  AccountRouter ..> PasswordResetAcceptedData
  AccountRouter ..> PasswordLinkCheckRequest
  AccountRouter ..> PasswordLinkCheckData
  AccountRouter ..> PasswordLinkRedemptionRequest
  AccountRouter ..> PasswordLinkRedemptionData
```

`router.py` 只 import `service` 與 `schemas`（import-linter「Routers do not use the data layer」）。`MailService` 從 `request.app.state.mail_service`、`PUBLIC_BASE_URL` 從 `request.app.state.settings` 取得，由依賴工廠注入；service 不讀 `app.state`。`deliver` 由 router 交給 `BackgroundTasks`，但它只用到建構時注入的 `MailService` 與 composer，不碰請求的 DB session（FastAPI 在背景工作執行前就已結束 `yield` 依賴）。

### 申請重設：步驟與交易

`PasswordResetService.request` 的固定順序（`*` 標出只有「帳號存在、啟用且未匿名化」才做的步驟）：

| #   | 步驟                                                                                                                                                                      | 有可用帳號                                                                        | 沒有帳號、停用或已匿名化                                                                                      |
| :-- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :-------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------ |
| 0   | schema 驗證：`email` 去前後空白後 1–1024 字元，不檢查形狀（UQ-8、T3）                                                                                                     | 同                                                                                | 同                                                                                                            |
| 1   | `normalize_email(email)`；`EmailTooLongError`（正規化後超過 254 字）→ 直接回 `ResetRequestOutcome({}, None)`，什麼都不寫（這種 Email 不可能有帳號，不構成查詢工具，T3）   | 同                                                                                | 同                                                                                                            |
| 2   | `PasswordResetRequestRepository.purge_before(policy.window_start(now))`：刪掉任何 Email 超過一小時的申請紀錄                                                              | 同                                                                                | 同                                                                                                            |
| 3   | `UserRepository.get_by_email(normalized)`                                                                                                                                 | 有列                                                                              | 沒有列，或有列但 `may_sign_in` 為否（SA #2 暫用值：停用與匿名化不寄；只用 Google 與尚未設定密碼的受邀者照寄） |
| 4   | `count_since(normalized, window_start(now))` ≥ 5 → **被擋**：commit（只含清除），回 `({}, None)`；不寫、不寄（SA #6、#7 暫用值）                                          | 同                                                                                | 同                                                                                                            |
| 5   | `add(AccountPasswordResetRequest(email=normalized, created_at=now))`                                                                                                      | 同                                                                                | 同                                                                                                            |
| 6\* | `invalidate_open_for_user(user.id, now)`：`WHERE user_id = :u AND used_at IS NULL AND invalidated_at IS NULL`，**不分用途、不看 `expires_at`**（SA #15 暫用值；01-03 Q7） | 做                                                                                | 不做                                                                                                          |
| 7\* | `new_opaque_token()`、`add(AccountPasswordToken(purpose="reset", expires_at=now+30m))`                                                                                    | 做                                                                                | 不做                                                                                                          |
| 8   | commit                                                                                                                                                                    | 同                                                                                | 同                                                                                                            |
| 9   | 回 `ResetRequestOutcome(data={}, pending=PendingResetMail(to, raw) 或 None)` → router 把 `deliver(pending)` 排進 `BackgroundTasks`、回 `202`                              | `pending` 有值                                                                    | `pending` 為 `None`                                                                                           |
| 10  | 回應送出後：`deliver(pending)`                                                                                                                                            | 組信、`enqueue`；`NOT_CONFIGURED` 時 `record_unsent_link`；佇列不可用時記一行警告 | 什麼都不做                                                                                                    |

例外與邊界：

- 第 7 步撞到 `account_password_token` 的部分唯一索引（同一個帳號兩個申請幾乎同時進來，只有 PostgreSQL 會發生）→ rollback，重做第 2–8 步一次（含重新計次）；第二次仍撞到就往上丟（`500`），比照 `RegistrationService` 的做法
- 佇列收不下（SA #11 暫用值）：畫面照樣是同一句，因為回應早已送出。剛寫的連結列**留著**：權杖原文只在記憶體、已丟掉，沒有人能用它；被第 6 步作廢的舊連結**不復原**；這次申請**算進次數**（T11）
- 沒有設定寄信服務（SA #12 暫用值）：照常產生連結，`deliver` 收到 `NOT_CONFIGURED` 後把連結交給 `record_unsent_link`；`PUBLIC_BASE_URL` 沒設時連結只有路徑加片段，由部署者自行補主機
- 寄送最終失敗（worker 重試用盡）不回報、不追蹤，畫面照樣同一句（01-03 Q5）
- 已登入的人繞過畫面送申請：不讀身分，結果與訪客相同

### 防止從回應或時間推知帳號是否存在

規格 01-03 §申請重設密碼 第 5、7、9 條與 Q5、Q8 要求畫面一樣；本設計再把回應與請求內的工作量做到一樣：

| 面向             | 做法                                                                                                                                                                    |
| :--------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| HTTP 狀態與 body | 一律 `202`、`data` 是空物件 `{}`；被擋、寄不出、沒有寄信服務也一樣。錯誤只有 `422`（與帳號無關）、`403 CSRF_FAILED`（與帳號無關）、`500`                                |
| 請求內的工作量   | 第 1–5 步與第 8 步兩條路相同：同一次清除、同一次 `SELECT users`、同一次 `COUNT`、同一次 `INSERT` 申請紀錄、同一次 commit。差別只有交易內多兩個語句（第 6、7 步）（T12） |
| 寄信             | **不在請求內**：`enqueue` 在回應送出之後才執行（T1）。Lite 層 `CELERY_TASK_ALWAYS_EAGER` 時寄送會同步呼叫寄信服務（數百毫秒），放在請求內就會讓有帳號的申請明顯變慢     |
| 紀錄             | `kind=password_reset` 的寄信紀錄只出現在伺服器端；收件者與連結不進一般紀錄（`mail-delivery`），沒有寄信服務時連結只進專用管道                                           |
| 次數上限         | 以正規化後的 Email 計，沒有帳號的 Email 也計（SA #7 暫用值）。被擋時兩條路都在第 4 步停下；它透露的只是「這個 Email 一小時內被申請過 5 次」，與帳號是否存在無關         |
| 測試             | 不量牆鐘時間；以替身斷言兩條路在 router 回應之前的呼叫序列（除第 6、7 步）與 commit 次數相同、回應 body 位元組相同，並斷言 `enqueue` 只在回應之後被呼叫（T12）          |

### 用連結設定密碼：步驟與交易

`PasswordLinkService.redeem`：

1. `PasswordHasher.hash(password)`：**在任何寫入之前**（T10）。SQLite 的寫鎖從第一個 `UPDATE` 持有到 commit，argon2id 放在交易外，鎖的時間只剩幾個語句；連結不能用時也雜湊一次，順便讓能用與不能用的耗時相近
2. `get_with_user(hash_token(raw))`：`SELECT account_password_token JOIN users`；查不到 → `LinkUnusableError`
3. `use_if_usable(token.id, now)`：`UPDATE account_password_token SET used_at = :now WHERE id = :id AND used_at IS NULL AND invalidated_at IS NULL AND expires_at > :now`；rowcount 不是 1 → `LinkUnusableError`（過期、已用過、已作廢不分原因，01-03 Q2）
4. `may_sign_in(user)` 為否 → `LinkUnusableError`（SA #17 暫用值：使用的當下帳號被停用就當成連結不能用；不寫 `invalidated_at`）
5. `user.hashed_password = hashed`、`user.credential_version += 1`，flush（security-agent-rules S4：01-05 列出的改動要加一）
6. `invalidate_open_for_user(user.id, now)`：其餘可用的連結（不分用途）一律作廢（SA #15 暫用值）
7. `SessionService.revoke_all(user.id, now)`：寫 `revoked_at`、不寫 `logged_out_at`（01-05 §四種改動讓所有裝置重新登入、Q9；受邀者也撤銷，SA #4 暫用值）
8. commit → 回 `PasswordLinkRedemptionData(purpose=token.purpose)` → router 回 `200`

步驟 2–7 任一處失敗都 rollback 整筆交易：密碼、連結（`used_at`）與登入狀態都不變（01-05 §業務流程 `安全事件撤銷` E1）。已 commit 之後再送同一個權杖只會拿到 `400`，不做冪等重放（比照 #723）。**不檢查** `mail_configured()`：寄信服務拿掉之後，已寄出的連結照常可用。

`PasswordLinkService.check` 只做第 2 步與「未用、未作廢、未過期、`may_sign_in`」四項判斷，全部在 Python 依讀到的列判斷，不寫任何東西、不 commit；能用回 `purpose`，不能用丟 `LinkUnusableError`。檢查與送出之間連結失效（另一個分頁先設定、又申請了一次），送出時由第 3 步擋下，回 `400`，畫面顯示失效面板、不顯示成功（01-03 Q10）。

### 連結權杖與連結形式

| 項目     | 做法                                                                                                                                                                                                                                                                                                 |
| :------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 產生     | `new_opaque_token()`（256 位元、URL-safe 43 字元），同 #723                                                                                                                                                                                                                                          |
| 儲存     | 只存 `hash_token(raw)`（SHA-256 hex，`char(64)`、唯一）；原文只出現在信裡或專用管道，不寫資料庫、不寫一般紀錄                                                                                                                                                                                        |
| 一次性   | 單一條件式 `UPDATE`，rowcount 為 1 才算搶到；兩個分頁同時送出，只有一個成功，兩種資料庫行為相同                                                                                                                                                                                                      |
| 有效期   | `reset` 30 分鐘（01-03 Q1，`PasswordResetPolicy.link_ttl`）；`invite` 24 小時（06-01，由 #728 寫入）。使用端只看存好的 `expires_at`，不分用途                                                                                                                                                        |
| 作廢     | `invalidated_at`；來源：同一個帳號再申請（01-03 Q7）、任一條成功設定密碼（SA #15）、#728 的重發、#727 的換 Email 與改密碼（SA #17，由那兩張呼叫 `invalidate_open_for_user`，T16）                                                                                                                    |
| 連結形式 | `{PUBLIC_BASE_URL}/account/reset-password#token=<raw>`；受邀者的連結同一個路徑，片段另帶 `&purpose=invite`（UQ-1、T7）。權杖放 **fragment**：不送到靜態主機與反向代理、不進 `Referer`；頁面讀出後清掉，以 JSON body 呼叫檢查與設定兩個端點。檢查用 `POST` 而不是 `GET`，連結值才不會進存取紀錄（T6） |
| 用途標記 | 只影響畫面文案（連結不能用時的卡片標題）；**後端不讀它**，用途以資料庫的 `purpose` 為準，連結能用時由檢查回應帶回                                                                                                                                                                                    |

### 重設密碼信

`PasswordResetMailComposer` 只組內容（SA #8 暫用值，比照 01-02 Q16）。字面由實作時依骨架寫，不得出現下表「不得出現」的東西。

| 項目         | 重設密碼信                                                                                     |
| :----------- | :--------------------------------------------------------------------------------------------- |
| 語言         | 同一封信先繁體中文、後英文；請求不需要語言參數                                                 |
| 主旨（草稿） | 「重設你的 Label Suite 密碼 / Reset your Label Suite password」                                |
| 內文要點     | 點連結設定新密碼；設定成功後所有裝置都要重新登入；沒有申請過就忽略這封信，密碼不會變           |
| 不得出現     | 有效期（比照 01-02 不寫）、帳號狀態（是否只用 Google、是否尚未設定密碼）、任何內部識別碼、姓名 |
| 格式         | 純文字必填；HTML 是固定骨架，唯一插入的值是連結，經 `html.escape`（Hard Rule 9）               |
| 放哪裡       | 字面放 `service/password_reset_mail.py` 的常數，不進 `messages.json`（同 #723 T11）            |
| 設定密碼信   | **不在本次**：受邀者的信由 #728 組與寄（T8）                                                   |

### 一次性連結的狀態

每一列只會從「可用」走到終點之一；狀態是推導值，不存狀態欄（字典 `account_password_token` 一節）。

```mermaid
stateDiagram-v2
  [*] --> 可用: request 寫入 reset 列（#728 寫入 invite 列）
  可用 --> 已使用: redeem 搶到 use_if_usable 且帳號可登入（寫 used_at）
  可用 --> 已作廢: 同帳號再申請／重發／其他連結成功設定／換 Email 或改密碼（寫 invalidated_at）
  可用 --> 已過期: now >= expires_at（不寫任何欄）
  可用 --> 暫時不能用: 帳號停用或匿名化（不寫任何欄）
  暫時不能用 --> 可用: 帳號重新啟用且未過期
  暫時不能用 --> 已過期: now >= expires_at
```

所有「不能用」對使用者都是同一句「連結無法使用，請重新申請」（01-03 Q2）。列的保留期限規格沒有定，仍待字典 D3（T13）。

### 交易邊界與 session 生命週期

| 項目           | 做法                                                                                                                                                 |
| :------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------- |
| API 的 session | 每個請求一個 async session（`get_db`），交易由 service 擁有並 commit；Repository 不 commit（B4）                                                     |
| 申請           | 一筆交易：清除、查帳號、計次、寫申請紀錄、作廢與寫連結，commit 一次；commit 之後、**回應送出之後**才排信（B4、T1）。`deliver` 不開 session           |
| 檢查           | 只讀；不 commit，請求結束時 session 關閉                                                                                                             |
| 設定密碼       | 雜湊在交易外；一筆交易：使用連結、寫密碼與 `credential_version`、作廢其餘連結、撤銷全部登入狀態，commit 一次；任何一步失敗整筆 rollback              |
| worker         | 沿用 `send_mail`，不開資料庫連線；本次不新增 task，worker 的 sync session 不受影響                                                                   |
| 雙資料庫       | 條件式 `UPDATE`、`COUNT`、唯一與部分唯一索引兩邊行為相同；SQLite 寫入序列化，PostgreSQL 預設 READ COMMITTED 下由部分唯一索引擋同一帳號的兩條可用連結 |
| 次數的競態     | `COUNT` 與 `INSERT` 之間沒有鎖：PostgreSQL 上同一個 Email 幾乎同時的幾次申請可能多受理一次。接受，不加鎖（同 #723 T14）                              |

### 待決問題怎麼落在設計上

| system-analysis 待決         | 暫用值（SA 建議）                                      | 落在哪裡                                                | 若決議不同要改什麼                                                                                                                           |
| :--------------------------- | :----------------------------------------------------- | :------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------- |
| #1 受邀者失效去向            | 同一面板、同一句、「重新申請」                         | 不影響後端：失效回應本來就不帶用途                      | 若改成「請聯絡系統管理員」，只改前端依用途標記換按鈕；後端不動                                                                               |
| #2 哪些帳號寄信              | 停用與匿名化不寄；只用 Google 與受邀者照寄             | 申請第 3 步的 `may_sign_in` 分支                        | 若受邀者不寄，加一個「`hashed_password` 為空且 `google_subject` 為空」的條件（分不出「受邀」與「只用 Google 而後被清掉」以外的狀態，見 T15） |
| #3 受邀者文案                | `Set Password` 等                                      | 不影響後端                                              | —                                                                                                                                            |
| #4 受邀者成功是否撤銷全部    | 撤銷                                                   | `redeem` 第 7 步，兩種用途一致                          | 若不撤銷，第 7 步依 `purpose` 分支                                                                                                           |
| #5 所有裝置登出那句          | 字面                                                   | 不影響後端                                              | —                                                                                                                                            |
| #6 第 6 次申請               | 不寄、同一句                                           | 申請第 4 步                                             | 若要另一句，需要一個新的成功碼或錯誤碼，且必須讓沒有帳號的 Email 也走得到（已經是）                                                          |
| #7 怎麼計次                  | 正規化 Email、含沒有帳號、滑動一小時、排不進佇列的不計 | `PasswordResetPolicy`、`account_password_reset_request` | **「排不進佇列的不計」本設計做不到**（T1、T11）：建議改為計入                                                                                |
| #8 信的內容                  | 中英雙語、只含連結、不寫有效期                         | `PasswordResetMailComposer`                             | 只改常數                                                                                                                                     |
| #9 Email／電子郵件           | 「電子郵件」                                           | 不影響後端                                              | —                                                                                                                                            |
| #10 平台沒回應字面           | 沿用                                                   | 不影響後端                                              | —                                                                                                                                            |
| #11 佇列不可用               | 同一句；撤回新連結讓舊連結繼續可用                     | 回應早已送出，同一句自然成立                            | **「撤回新連結、復原舊連結」本設計不做**（T11）                                                                                              |
| #12 沒有寄信服務             | 走專用管道；沒有對外網址就記路徑                       | `deliver` 與 composer                                   | —                                                                                                                                            |
| #13 回應與耗時一致           | 位元組相同、只排入背景                                 | 見上節；排信移到回應之後（T1）                          | —                                                                                                                                            |
| #14 受邀者做到哪             | 點開之後的全部                                         | 使用端與用途無關；產生端不做                            | 若全部留給 #728，本次只是不測 `invite` 列                                                                                                    |
| #15 互相作廢                 | 一個帳號一條可用連結                                   | 部分唯一索引與 `invalidate_open_for_user`               | 若分用途，索引改 `(user_id, purpose)`、作廢加 `purpose` 條件                                                                                 |
| #16 01-05 Scenario 歸屬      | 本次驗收                                               | `redeem` 第 7 步                                        | —                                                                                                                                            |
| #17 作廢原因由未實作功能觸發 | 使用當下檢查啟用；其餘交 #727、#728                    | `may_sign_in` 在檢查與設定兩處；T16                     | —                                                                                                                                            |
| #18 已登入的人開連結         | 前往儀表板、連結不被使用                               | 純前端守門；後端不讀身分                                | —                                                                                                                                            |
| #19 何時檢查                 | 開啟時查一次、送出再查                                 | `createPasswordLinkCheck` 與 `redeem` 第 3 步           | 若只在送出時查，刪掉檢查端點                                                                                                                 |
| #20 字典有效期               | 依用途 30 分鐘／24 小時                                | 字典已校正                                              | —                                                                                                                                            |

## 關鍵情境

每張圖的標題是規格「驗收標準」的 Scenario 名稱（01-03，另有一張 06-01、一張 01-05）。只畫後端參與的情境；純前端的（欄位錯誤、語言切換、密碼顯示切換、送出中不可互動、平台沒有回應、已登入者被導走）不畫。參與者到 Router 回傳回應為止。

### Scenario: 申請成功顯示通用訊息

Email 有可用帳號的那一條路；同一張圖也涵蓋「再申請讓先前的連結作廢」的作廢那一步。

```mermaid
sequenceDiagram
  participant C as Client
  participant X as CsrfMiddleware
  participant R as create_password_reset_request
  participant S as PasswordResetService
  participant A as PasswordResetRequestRepository
  participant U as UserRepository
  participant T as PasswordTokenRepository
  participant DB as 資料庫
  C->>X: POST /api/v1/password-reset-requests（JSON：email）
  X->>X: 沒有 access cookie 就不驗；有則驗 X-CSRF-Token
  X->>R: 交給路由
  R->>R: PasswordResetRequest 驗證（去空白後 1–1024 字元，不檢查形狀）
  alt 欄位驗證失敗（缺欄位、全是空白、超長、未宣告的欄位）
    R-->>C: 422 VALIDATION_FAILED
  end
  R->>S: request(email, now)
  S->>S: normalize_email（超過 254 字：直接回、不寫）
  S->>A: purge_before(now - 1h)
  A->>DB: DELETE 超過一小時的申請紀錄
  S->>U: get_by_email(normalized)
  U->>DB: SELECT users
  DB-->>U: 一列，may_sign_in 為真
  S->>A: count_since(normalized, now - 1h)
  A->>DB: SELECT COUNT(*)
  DB-->>A: 小於 5
  S->>A: add(AccountPasswordResetRequest)
  S->>T: invalidate_open_for_user(user_id, now)
  T->>DB: UPDATE SET invalidated_at WHERE user_id AND 未用 AND 未作廢（不分用途、不看 expires_at）
  S->>T: add(AccountPasswordToken：purpose reset、token_hash、expires_at = now + 30m)
  S->>DB: INSERT 兩列、commit
  S-->>R: ResetRequestOutcome(data {}, pending(to, raw))
  R->>R: background.add_task(service.deliver, pending)
  R-->>C: 202 成功外層，data {}
  Note over R,S: 回應送出之後才執行 deliver：組信、enqueue（不在本圖的回應路徑上）
```

### Scenario: 申請成功不透露帳號是否存在

沒有帳號（或停用、已匿名化）的那一條路：回應路徑上的工作與上一張相同，少了交易內的作廢與寫連結。

```mermaid
sequenceDiagram
  participant C as Client
  participant R as create_password_reset_request
  participant S as PasswordResetService
  participant A as PasswordResetRequestRepository
  participant U as UserRepository
  participant DB as 資料庫
  C->>R: POST /api/v1/password-reset-requests（從來沒註冊過的 Email）
  R->>S: request(email, now)
  S->>A: purge_before(now - 1h)
  S->>U: get_by_email(normalized)
  U->>DB: SELECT users
  DB-->>U: 沒有列（或有列但停用、已匿名化）
  S->>A: count_since(normalized, now - 1h)
  S->>A: add(AccountPasswordResetRequest)（沒有帳號的 Email 也寫，計次一致）
  S->>DB: INSERT、commit
  S-->>R: ResetRequestOutcome(data {}, pending None)
  R->>R: background.add_task(service.deliver, None)
  R-->>C: 202 成功外層，data {}，與有帳號時位元組相同
  Note over R,S: 回應之後 deliver(None) 什麼都不做
```

### Scenario: 每小時申請超過五次被擋

```mermaid
sequenceDiagram
  participant C as Client
  participant R as create_password_reset_request
  participant S as PasswordResetService
  participant A as PasswordResetRequestRepository
  participant U as UserRepository
  participant DB as 資料庫
  C->>R: POST /api/v1/password-reset-requests（同一個 Email 一小時內第 6 次）
  R->>S: request(email, now)
  S->>A: purge_before(now - 1h)
  S->>U: get_by_email(normalized)（有沒有帳號都一樣）
  S->>A: count_since(normalized, now - 1h)
  A->>DB: SELECT COUNT(*)
  DB-->>A: 5
  S->>DB: commit（只含清除；不寫申請紀錄、不作廢、不寫連結）
  S-->>R: ResetRequestOutcome(data {}, pending None)
  R-->>C: 202 成功外層，data {}，與沒被擋時相同（SA #6 暫用值）
```

### Scenario: 寄不出信也顯示同一句

`deliver` 在回應送出之後執行；兩種寄不出的情況都不影響已送出的回應。

```mermaid
sequenceDiagram
  participant R as create_password_reset_request
  participant S as PasswordResetService.deliver
  participant M as PasswordResetMailComposer
  participant E as MailService
  participant UL as record_unsent_link
  Note over R: 已回 202（data {}），回應已送出
  R->>S: deliver(pending)（BackgroundTasks）
  S->>M: reset(to, link_for(raw))
  M-->>S: MailMessage（中英雙語，kind=password_reset）
  S->>E: enqueue(message)
  alt QUEUED
    E-->>S: 交給 send_mail；寄送最終失敗也不回報
  else NOT_CONFIGURED（部署沒有寄信服務）
    E-->>S: NOT_CONFIGURED
    S->>UL: record_unsent_link("password_reset", link)（PUBLIC_BASE_URL 沒設時只有路徑加片段）
  else MailQueueUnavailableError
    E-->>S: 例外
    S->>S: 記一行警告（不含收件者與連結），不丟例外；連結列留著，權杖原文丟掉
  end
```

### Scenario: 連結有效時顯示兩個密碼欄

```mermaid
sequenceDiagram
  participant C as Client（設定密碼頁）
  participant X as CsrfMiddleware
  participant R as create_password_link_check
  participant S as PasswordLinkService
  participant T as PasswordTokenRepository
  participant DB as 資料庫
  C->>X: POST /api/v1/password-link-checks（JSON：token，取自網址片段）
  X->>R: 在放行清單，不驗 CSRF
  R->>R: PasswordLinkCheckRequest 驗證（1–512 字元）
  R->>S: check(raw_token, now)
  S->>T: get_with_user(hash_token(raw))
  T->>DB: SELECT account_password_token JOIN users
  DB-->>T: 一列
  S->>S: 未用、未作廢、expires_at > now、may_sign_in(user)
  S-->>R: PasswordLinkCheckData(purpose)
  R-->>C: 200 成功外層，data.purpose（reset 或 invite）
  Note over S,DB: 不寫任何東西、不 commit，連結仍可用
```

### Scenario: 連結已經不能用

同一張圖也涵蓋「同一個連結被點開兩次」「改完密碼後再點舊連結」「連結不能用不分原因」「再申請讓先前的連結作廢」（開第一封信）與「連結有效期三十分鐘」的後端那一側。

```mermaid
sequenceDiagram
  participant C as Client（設定密碼頁）
  participant R as create_password_link_check
  participant S as PasswordLinkService
  participant T as PasswordTokenRepository
  participant DB as 資料庫
  C->>R: POST /api/v1/password-link-checks（token）
  R->>S: check(raw_token, now)
  S->>T: get_with_user(hash_token(raw))
  T->>DB: SELECT JOIN users
  alt 查不到（權杖錯、被改壞）
    S-->>R: LinkUnusableError
  else used_at 有值（點開兩次、改完密碼後再點）
    S-->>R: LinkUnusableError
  else invalidated_at 有值（又申請了一次、其他連結已成功、重發）
    S-->>R: LinkUnusableError
  else expires_at <= now（超過 30 分鐘；受邀 24 小時）
    S-->>R: LinkUnusableError
  else 帳號停用或已匿名化
    S-->>R: LinkUnusableError
  end
  R-->>C: 400 ACCOUNT_LINK_UNUSABLE（「連結無法使用，請重新申請」），不說明原因、不帶用途
```

### Scenario: 重設成功顯示成功面板

同一張圖也涵蓋「成功面板說所有裝置會被登出」的後端那一側，以及 01-05 的「密碼重設成功後所有裝置重新登入」。

```mermaid
sequenceDiagram
  participant C as Client（設定密碼頁）
  participant X as CsrfMiddleware
  participant R as create_password_link_redemption
  participant S as PasswordLinkService
  participant H as PasswordHasher
  participant T as PasswordTokenRepository
  participant SS as SessionService
  participant DB as 資料庫
  C->>X: POST /api/v1/password-link-redemptions（JSON：token、password）
  X->>R: 在放行清單，不驗 CSRF
  R->>R: PasswordLinkRedemptionRequest 驗證（token 1–512；password 8–1024 且符合 password_meets_policy）
  R->>S: redeem(raw_token, password, now)
  S->>H: hash(password)（交易外）
  S->>T: get_with_user(hash_token(raw))
  T->>DB: SELECT JOIN users
  S->>T: use_if_usable(token_id, now)
  T->>DB: UPDATE SET used_at WHERE 未用、未作廢、未過期
  DB-->>T: rowcount 1
  S->>S: may_sign_in(user) 為真
  S->>DB: UPDATE users SET hashed_password、credential_version + 1（flush）
  S->>T: invalidate_open_for_user(user_id, now)
  T->>DB: UPDATE 其餘可用的連結 SET invalidated_at
  S->>SS: revoke_all(user_id, now)
  SS->>DB: UPDATE account_session SET revoked_at（不寫 logged_out_at）
  S->>DB: commit
  S-->>R: PasswordLinkRedemptionData(purpose reset)
  R-->>C: 200 成功外層，data.purpose；不發也不清 cookie
  Note over C,DB: 其他裝置下一個請求：access token 的 credential_version 不符、refresh token 的登入狀態已撤銷 → 401
```

### Scenario: 作廢的連結不會顯示成功

檢查與送出之間連結被作廢、或繞過檢查直接送出；也涵蓋 01-05 的「改動中途失敗就全部回到原狀」。

```mermaid
sequenceDiagram
  participant C as Client（設定密碼頁）
  participant R as create_password_link_redemption
  participant S as PasswordLinkService
  participant H as PasswordHasher
  participant T as PasswordTokenRepository
  participant DB as 資料庫
  C->>R: POST /api/v1/password-link-redemptions（被作廢但沒用過的 token、合規的 password）
  R->>S: redeem(raw_token, password, now)
  S->>H: hash(password)
  S->>T: get_with_user(hash_token(raw))
  S->>T: use_if_usable(token_id, now)
  T->>DB: UPDATE ... WHERE invalidated_at IS NULL ...
  DB-->>T: rowcount 0
  alt rowcount 0，或帳號停用、已匿名化，或之後任一步出錯
    S->>DB: rollback（密碼、used_at、其他連結與登入狀態都不變）
    S-->>R: LinkUnusableError
  end
  R-->>C: 400 ACCOUNT_LINK_UNUSABLE，不顯示成功
```

### Scenario: 新密碼不符組成規則

代表所有繞過前端檢查的欄位錯誤：後端以同一條 `password_meets_policy` 再驗一次。

```mermaid
sequenceDiagram
  participant C as Client
  participant R as create_password_link_redemption
  participant S as PasswordLinkService
  C->>R: POST /api/v1/password-link-redemptions（password 只有 6 個字元）
  R->>R: PasswordLinkRedemptionRequest 驗證：長度不足
  R-->>C: 422 VALIDATION_FAILED，errors[0].field = password
  Note over S: service 沒有被呼叫：不雜湊、不使用連結，連結仍可用
```

### Scenario: 受邀者在期限內設定密碼

規格 06-01 的 Scenario；連結由 #728 產生，本次以測試資料寫入 `invite` 列（24 小時）。與「重設成功顯示成功面板」是同一段，只有用途不同。

```mermaid
sequenceDiagram
  participant C as Client（設定密碼頁，網址片段帶 purpose=invite）
  participant RC as create_password_link_check
  participant RR as create_password_link_redemption
  participant S as PasswordLinkService
  participant DB as 資料庫
  C->>RC: POST /api/v1/password-link-checks（token；用途標記不送後端）
  RC->>S: check(raw_token, now)
  S->>DB: SELECT JOIN users（帳號 hashed_password 為空、啟用）
  RC-->>C: 200，data.purpose = invite
  C->>RR: POST /api/v1/password-link-redemptions（token、password）
  RR->>S: redeem(raw_token, password, now)
  S->>DB: 使用連結、寫 hashed_password 與 credential_version、作廢其餘連結、revoke_all、commit
  RR-->>C: 200，data.purpose = invite
  Note over C,DB: 之後可以用 Email 與密碼登入；06-01 的「設定密碼狀態」由 hashed_password 推導，變成已設定
```

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`

| 節                                      | 異動               | 摘要                                                                                                                                                                                                                 |
| :-------------------------------------- | :----------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 開頭 description、模組一覽              | 修改               | 44 張表；`account` 端點欄加 `createPasswordResetRequest`、`createPasswordLinkCheck`、`createPasswordLinkRedemption`，契約欄加承接 01-02、01-03 的 capability                                                         |
| 預定模組與資料表歸屬                    | 修改               | `account` 列改成 9 張、model 6 張（含本次兩張），受邀者連結的產生寫成未實作；「43 張表的歸屬」改成 44 張、`account` 組 9 張；逐表對照插入 `account_password_reset_request` 並重新編號；§待決 第 1 列的字典張數跟著改 |
| `account` 開頭段與層表                  | 修改               | 範圍加用一次性連結設定密碼、端點數改十二、規格依據加 01-03；Router、Repository、Models、Schemas 四列加本次的 handler、repository、model 與 schema                                                                    |
| `account` 的 `service/` 檔案表          | 新增三列、修改兩列 | 新增 `password_reset.py`、`password_reset_mail.py`、`password_link.py`；`session.py` 寫出 `revoke_all` 的兩個呼叫端；`errors.py` 註明 `LinkUnusableError` 共用                                                       |
| `account` 分層與類別                    | 修改               | classDiagram 加三個 handler、`PasswordResetService`、`PasswordResetPolicy`、`PasswordResetMailComposer`、`PasswordLinkService`、`PasswordTokenRepository`、`PasswordResetRequestRepository` 與依賴                   |
| `account` 主要情境                      | 新增一張           | 「用連結設定新密碼後所有裝置重新登入」；並加一句申請重設兩條路相同、信在回應之後排入                                                                                                                                 |
| 後端基礎建設 › `core/` 各模組、請求管線 | 修改               | `csrf.py` 的放行清單改成七條（加檢查連結與用連結設定密碼）                                                                                                                                                           |
| 後端基礎建設 › 背景工作與寄信           | 修改一句           | 消費者加 `PasswordResetService`：`deliver` 以 `BackgroundTasks` 在回應之後執行、沒有寄信服務時呼叫 `record_unsent_link`                                                                                              |
| 決策紀錄                                | 新增一列           | 依據本 change（規劃，待實作後校正）                                                                                                                                                                                  |

## 資料模型異動

- 字典：`docs/diagrams/architecture/data-table-dictionary.mdx`
- ER：`docs/diagrams/architecture/database-schema.er.json`

字典已先改、ER 已同步，`pnpm check:er` 通過。本節只摘要，欄位、限制與四格表以字典為準。

**表的取捨。** 字典本來就有候選表 `account_password_token`（重設與邀請共用的一次性連結表，01-03 的資料規劃入口指向它），它的欄位（`purpose`、`token_hash`、`expires_at`、`used_at`、`invalidated_at`、`user_id` FK）正好是連結需要的，所以**連結沿用它**，不另建。它沒辦法承接計次：`user_id` 是 NOT NULL FK，寫不進沒有帳號的 Email，而 SA #7 暫用值要求沒有帳號的 Email 也計、申請頁也要對兩者做同樣的寫入，所以**計次另建一張只有三欄的 `account_password_reset_request`**（T2）。

| 表                               | 異動                                                                        | 欄位／索引                                                                                                                                                                                                                                                                                             | 波及的表（依字典 FK 與被參照）                                      | Alembic migration 可逆                                                                                         | SQLite 與 PostgreSQL 的差異                                                                                                                                                                                                                 |
| :------------------------------- | :-------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `account_password_token`         | 落地候選表並校正（字典欄數不變）                                            | `id` 由 `bigint` 改 `uuid`（T6）；`user_id` FK → `users.id` CASCADE、索引，另加**部分唯一索引** `(user_id) WHERE used_at IS NULL AND invalidated_at IS NULL`（SA #15）；`token_hash` 唯一；`purpose` CHECK `reset`／`invite`；`expires_at` 的來源補 06-01 的 24 小時（SA #20）；寫入者與不可變欄位補齊 | 參照 `users`（CASCADE；帳號沒有刪除路徑，不會觸發）；不被任何表參照 | 可逆：`downgrade` `drop_table`（含索引）；刪掉的只有未過期或已用過的連結，使用者重新申請即可，`users` 不受影響 | 部分唯一索引用 `postgresql_where`、`sqlite_where`（同 `users.is_seeder`）；`purpose` 的 CHECK 兩邊相同；時間欄用 `UtcDateTime`；`uuid` 用 SQLAlchemy `Uuid`；SQLite 要開外鍵（既有的 `PRAGMA foreign_keys=ON`）CASCADE 才生效；沒有 JSON 欄 |
| `account_password_reset_request` | 新增（`account` 組第 9 張；字典 43 → 44 張、379 → 382 欄，單欄 FK 不變 42） | `id`、`email`（正規化後，`varchar(254)`）、`created_at`；複合索引 `(email, created_at)`                                                                                                                                                                                                                | 無：沒有 FK，也不被參照                                             | 可逆：`downgrade` `drop_table`；只丟掉一小時內的計次，最壞是上限暫時重新計算                                   | 沒有部分索引與 CHECK；兩邊相同                                                                                                                                                                                                              |

兩張表在同一個 revision 建立，`downgrade` 依相反順序刪除。字典另外改了：開頭與 §一 的規模數字、§九個領域分組 與 §二 的 `account` 張數（8 → 9）、§`account` 組不進表的推導值（重設連結的狀態也看帳號是否啟用；新增「一小時內的申請次數」）、附錄統計、§待決 第 5 列（新表沒有全域清除排程），以及決策紀錄兩列。ER 同步兩張表、標題與摘要數字、`account` 組的說明；新表的說明**不寫** `規格來源` 宣告行（帳號層權威頁慣例，與 `account_registration_request` 相同），所以 01-03 的資料規劃入口不必改。`data-field-inventory.mdx` **不改**。

## 權限檢查點

| 檢查                          | 在哪一層                                              | 做法                                                                                                                                                                                                                                 |
| :---------------------------- | :---------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 授權四段（S3）                | 不適用                                                | 三個端點都是登入前的動作，PRD §權限矩陣 對不到任何一格（規格 01-03 §使用角色 第三欄）；不掛 `get_current_principal`、不掛 `require_permission`，**沒有放寬任何矩陣格**                                                               |
| 身分來源（S1）                | 檢查與設定                                            | 「身分」就是連結權杖本身（只有收到信或部署者轉交的人拿得到）；設定密碼只改權杖所屬的那一個帳號（01-03 `E (o)`）。不讀任何 cookie，不發 cookie（S2）                                                                                  |
| 帳號狀態                      | `PasswordResetService.request`、`PasswordLinkService` | `may_sign_in`：停用或已匿名化的帳號不產生連結、既有連結當成不能用                                                                                                                                                                    |
| CSRF（S2）                    | `CsrfMiddleware`                                      | 申請照預設；檢查與設定加進放行清單（T5）                                                                                                                                                                                             |
| 欄位遮蔽（S4）                | Schema                                                | 申請回 `{}`；檢查與設定只回 `purpose`。帳號的任何欄位（含姓名與 Email，01-03 §資料欄位 說明）、`hashed_password`、`credential_version`、權杖原文與雜湊、連結與申請紀錄的識別碼、帳號是否存在、寄信成敗、是否被擋，一律不在任何回應裡 |
| 不透露 Email 狀態             | Service 與 Router                                     | 見 [§防止從回應或時間推知帳號是否存在](#防止從回應或時間推知帳號是否存在)                                                                                                                                                            |
| 測試集答案隔離（Hard Rule 6） | 不適用                                                | 三個端點都不讀任務、資料集、標記或答案；`app.mail` 在 import 圖上到不了業務模組。標記員在登入前也是訪客，拿到的回應同樣只有上面那幾欄                                                                                                |
| 任務設定驅動（Hard Rule 5）   | 不適用                                                | 與任務類型無關；`purpose` 與 `kind=password_reset` 是連結與寄信紀錄的標籤，不是任務類型                                                                                                                                              |

## 技術待決問題

本份新找出的技術問題，都附建議；由 clarification 依建議定案或改判。

| #   | 問題                                                                                            | 影響                                                                                                                                                                                                                                                                                                                                                                                                      | 建議                                                                                                                                                                                                                                             |
| :-- | :---------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| T1  | 申請重設的信要在請求內排入（照 #723），還是在回應送出之後排入？                                 | 請求內排入時，Lite 層 `CELERY_TASK_ALWAYS_EAGER` 會在請求內同步呼叫寄信服務（數百毫秒），只有有帳號的申請會變慢，等於一個查詢工具；01-03 只寄給有帳號的 Email，沒辦法像 #723 一樣讓兩條路都寄一封。回應之後排入要用 FastAPI 的 `BackgroundTasks`，而 ADR-003 D8 在「非同步任務用什麼」時沒有採用 `BackgroundTasks`。代價：佇列收不下時無法回頭撤銷或不計次（T11）；行程在回應後、排入前結束時這封信會遺失 | **回應之後排入**。`BackgroundTasks` 只做一次 `enqueue` 發布，寄送與重試仍走 Celery，不違背 D8 不用它跑長工作的理由；這一點屬 ADR 的解讀，請 clarification 確認                                                                                   |
| T2  | 計次存在哪裡？                                                                                  | `account_password_token` 的 `user_id` 是 NOT NULL FK，數不到沒有帳號的 Email；Redis 在 Lite 層沒有；只數有帳號的連結會讓兩條路的寫入不同                                                                                                                                                                                                                                                                  | 新表 `account_password_reset_request`（三欄、無 FK、一小時後可刪），申請時順手清除；登入失敗鎖定（#726）另行設計，不共用                                                                                                                         |
| T3  | 申請頁的 Email 驗證到哪裡（UQ-8）？                                                             | 規格只要求必填、不檢查格式；但後端仍要有長度上限（Hard Rule 9）                                                                                                                                                                                                                                                                                                                                           | 去前後空白後 **1–1024 字元**都回 `202`，不檢查形狀；正規化後超過 254 字直接回 `202`、什麼都不寫（不可能有帳號，不洩漏）。只剩全是空白與超過 1024 字回 `422`，前端照 UQ-8 當成「平台沒有回應」                                                    |
| T4  | 三個端點的成功狀態碼與 `data`                                                                   | api-agent-rules A1：建立 `201` 要帶 `Location`；`202` 是非同步受理且不得確認建立了什麼                                                                                                                                                                                                                                                                                                                    | 申請 `202`、`data` 為空物件 `{}`（不回 Email：畫面不需要，少一個欄位就少一處可能洩漏）；檢查 `200`（以 `POST` 讀取，理由見 T6）；設定 `200`（更新既有帳號的密碼，沒有可讀的新資源，不是 `201`）。三者都包 envelope，沒有例外                     |
| T5  | 檢查與設定要不要進 CSRF 放行清單？                                                              | 不放行時，瀏覽器留著過期或另一段登入狀態的 cookie，頁面會拿到 `403 CSRF_FAILED`；放行的風險是攻擊者讓受害者替「攻擊者自己的帳號」設密碼，沒有實害，且端點只收 JSON（必定預檢、CORS allowlist 擋跨站）                                                                                                                                                                                                     | 放行，理由與 `createRegistrationVerification` 相同；申請照預設（同 `createRegistration`）                                                                                                                                                        |
| T6  | 字典的 `account_password_token.id` 用 `bigint`；檢查用 `GET` 還是 `POST`                        | SQLite 的 `BIGINT` 主鍵不會自動遞增，要另寫型別變體；已落地的帳號表都用 `uuid`。`GET` 帶權杖會進存取紀錄                                                                                                                                                                                                                                                                                                  | `id` 改 `uuid`（字典已改）；檢查用 `POST` 加 JSON body                                                                                                                                                                                           |
| T7  | 頁面怎麼分辨重設與受邀的連結（UQ-1）？                                                          | 不能用時後端不得帶用途；但受邀者失效面板的標題不同                                                                                                                                                                                                                                                                                                                                                        | **採用 ui-design 的提案**：同一個路徑 `/account/reset-password`，受邀者的片段另帶 `&purpose=invite`，與權杖一起讀出清掉；後端不讀標記，連結能用時以檢查回應的 `purpose` 為準。#728 產生受邀連結時照這個形式（建議由主 session 折進 #728 的清單） |
| T8  | 受邀者的連結與設定密碼信在本次做到哪？                                                          | 只做使用端時，`invite` 列只能靠測試資料產生；`e2e/shared/account_db.py` 的 docstring 寫「never mints a token」                                                                                                                                                                                                                                                                                            | 本次**不做**產生端與信件組成（不寫沒有呼叫端的程式），留給 #728；e2e helper 加 `invite`、`expire-link` 兩個指令並改寫 docstring：它寫的是一次性連結列，仍不發登入 cookie                                                                         |
| T9  | 設定成功時要不要 `credential_version` 加一、要不要清這一台的 cookie？                           | S4 要求 01-05 列出的改動加一並撤銷；這一台通常沒有登入（已登入者被前端導走）                                                                                                                                                                                                                                                                                                                              | 加一並 `revoke_all`；回應不發也不清 cookie。繞過畫面的已登入者若正是同一個帳號，下一個請求會拿到 `401` 回到登入頁，符合 01-05「這一台也要重新登入」                                                                                              |
| T10 | 新密碼在交易內還是交易外雜湊？                                                                  | 交易內雜湊會讓 SQLite 的寫鎖多持有一次 argon2id 的時間；交易外則連結不能用時也花一次雜湊                                                                                                                                                                                                                                                                                                                  | 交易外、在任何寫入之前雜湊                                                                                                                                                                                                                       |
| T11 | 佇列收不下時：要不要撤回新連結、復原被作廢的舊連結、不算進次數（SA #7、#11 的建議）？           | 回應已送出（T1），補救要在背景另開 session 與交易；復原舊連結還有競態                                                                                                                                                                                                                                                                                                                                     | 都不做：新連結的權杖原文已丟、沒有人能用；舊連結不復原、這次照算（同 #723 T6）。佇列故障時使用者重試即可，最多被靜默擋到一小時後                                                                                                                 |
| T12 | 兩條路在請求內並非完全相同：有可用帳號時交易內多兩個語句（作廢、寫連結）                        | 差異在毫秒以下，混在網路抖動裡；要完全相同就得對沒有帳號的 Email 也寫一列假連結，而連結表要求 FK                                                                                                                                                                                                                                                                                                          | 接受；測試斷言兩條路的回應位元組相同、共同步驟的呼叫序列與 commit 次數相同、`enqueue` 只在回應之後被呼叫                                                                                                                                         |
| T13 | 兩張表的保留                                                                                    | `account_password_token` 的保留規格沒定（字典 D3）；申請紀錄只在申請時順手清                                                                                                                                                                                                                                                                                                                              | 本次不清連結列（待 D3）；申請紀錄一小時後刪、沒有全域排程，併入字典 §待決 第 1 列一起決定（#726）                                                                                                                                                |
| T14 | #723 的「已有帳號說明信」寫「忘記密碼可以重設」但沒有連結，01-03 的申請頁這次才出現             | 不在 01-03 範圍，也不在本次呼叫的程式路徑上                                                                                                                                                                                                                                                                                                                                                               | 本次不改；若要補連結，由主 session 決定折進哪一張既有 issue                                                                                                                                                                                      |
| T15 | 06-01 的「設定密碼狀態」由 `hashed_password` 有無推導；只用 Google 的帳號也是空值               | #728 判斷「重發」是否出現時，會把只用 Google 的帳號當成尚未設定密碼                                                                                                                                                                                                                                                                                                                                       | 本次不處理；記給 #728                                                                                                                                                                                                                            |
| T16 | 01-03 §連結無法使用 第 5 條的「Email 換過」「密碼改過」由 #727（與 06-01 改 Email 的 #728）觸發 | 那幾個動作若不作廢連結，舊的重設連結會在換 Email 後仍可用                                                                                                                                                                                                                                                                                                                                                 | 本次提供 `PasswordTokenRepository.invalidate_open_for_user`；#727、#728 在換 Email、改密碼時於同一筆交易呼叫它（建議由主 session 折進兩張的清單，SA #17）                                                                                        |
