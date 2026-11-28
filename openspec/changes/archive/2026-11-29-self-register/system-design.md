# System Design

本份是 change `self-register`（Issue #723，規格 01-02 註冊）的後端技術藍圖。脈絡基準是 `system-analysis.md`；端點的欄位、錯誤碼與權限細節在 `api-contract.md`，本份不重寫。畫面與前端路由屬 `ui-design.md`。

照定案寫、不再列成待決的三件事：模組內分層（本次全部落在 `app/modules/account/`）、成功回應包一層 envelope、路徑前綴 `/api/v1`。

**待決問題的狀態。** 已全部決議或定案（`clarification.md` Q1–Q14 與技術預設 D1–D16；2026-11-28）。規格決議是 clarification Q1–Q11，回寫到 `docs/specs/01-account/02-register.mdx` 的 **Q11–Q21**；Q12–Q14 與 D1–D16 是技術與解讀類，依上游建議由主 session 定案並留痕。下面的「暫用值」欄已改為**定案值**，對照見 [§待決問題怎麼落在設計上](#待決問題怎麼落在設計上)；本份另外找出的 T1–T14 也都已定案，見 [§技術待決問題](#技術待決問題)。

## 分層與類別

### 骨架

自行註冊分兩個請求，各自是一筆交易：

1. **送出**（`POST /api/v1/registrations`，`createRegistration`）：檢查部署有沒有設定寄信服務 → 驗證欄位 → 正規化 Email → 雜湊密碼 → 檢查這個 Email 一小時內的送出次數 → 寫一筆**待驗證的註冊請求**、commit → 排入一封信 → `202`。不建立帳號（規格 01-02 §卡控機制「送出表單 不建立帳號」）
2. **點連結**（`POST /api/v1/registration-verifications`，`createRegistrationVerification`）：以連結權杖的雜湊找到那筆請求 → 條件式標記為已使用 → 建立帳號 → 開始一段登入狀態 → commit → `201`，發三個 session cookie（規格 01-02 Q2）

已有帳號與沒有帳號兩條路在**送出**這一步做完全相同的工作，只差信的內容（見 [§防止從回應或時間推知帳號是否存在](#防止從回應或時間推知帳號是否存在)）。

### 目錄

新增與修改的檔案都在既有的 `account` 模組與 `core` 裡，不新增業務模組（tag 仍是 `account`，api-agent-rules A1 §OpenAPI tag）。

| 路徑                                                            | 異動 | 內容                                                                                                                                                                                                                                                    |
| :-------------------------------------------------------------- | :--- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `app/modules/account/router.py`                                 | 修改 | 加 `create_registration`、`create_registration_verification` 兩個 handler                                                                                                                                                                               |
| `app/modules/account/schemas.py`                                | 修改 | 加 `RegistrationRequest`、`RegistrationAcceptedData`、`RegistrationVerificationRequest`；回應沿用 `SessionData`                                                                                                                                         |
| `app/modules/account/service/registration.py`                   | 新增 | `RegistrationService`、`RegistrationPolicy`、依賴工廠 `get_registration_service` 與 `require_self_registration`                                                                                                                                         |
| `app/modules/account/service/registration_mail.py`              | 新增 | `RegistrationMailComposer`：組兩種信與信中連結；只組內容，寄送交給 `app.mail`                                                                                                                                                                           |
| `app/modules/account/service/session.py`                        | 修改 | `SessionService` 加 `end_on_this_device(raw_refresh, now)`：撤銷這一台的那段登入狀態、不記登出、不 commit（點連結時新帳號取代目前的登入狀態用）                                                                                                         |
| `app/modules/account/service/errors.py`                         | 修改 | 加三個錯誤：`RegistrationUnavailableError`、`RegistrationQueueUnavailableError`、`LinkUnusableError`                                                                                                                                                    |
| `app/modules/account/service/__init__.py`                       | 修改 | re-export 上述公開名稱                                                                                                                                                                                                                                  |
| `app/modules/account/repository.py`                             | 修改 | 加 `RegistrationRequestRepository`                                                                                                                                                                                                                      |
| `app/modules/account/models.py`                                 | 修改 | 加 `AccountRegistrationRequest`                                                                                                                                                                                                                         |
| `app/core/passwords.py`                                         | 修改 | 承接 `password_meets_policy` 與 `MAX_PASSWORD_LENGTH`（目前在 `service/seeder.py`），schema 與 Seeder 共用（技術待決 T8）                                                                                                                               |
| `app/core/email_identity.py`                                    | 修改 | 承接 Email 形狀規則 `[^@\s]+@[^@\s]+`（目前在 `scripts/create_seeder.py`），schema 與 Seeder 共用（技術待決 T12）                                                                                                                                       |
| `app/core/config.py`                                            | 修改 | `Settings` 加 `public_base_url`（`PUBLIC_BASE_URL`），見 [§信中連結的對外網址](#信中連結的對外網址)                                                                                                                                                     |
| `app/core/csrf.py`                                              | 修改 | `CSRF_EXEMPT_OPERATIONS` 加 `("POST", "/api/v1/registration-verifications")`（技術待決 T5）                                                                                                                                                             |
| `app/core/config.py`（續）、`app/mail/transport.py`             | 修改 | `mail-delivery` 的擴充（D2、技術待決 T9）：`Settings` 加 `RESEND_API_BASE_URL`（預設 `https://api.resend.com`），**只在非正式層可覆寫**，正式層設了就 `ConfigError`；`ResendTransport` 從設定組出 `{base}/emails`，不再寫死網址。e2e 的收信替身接在這裡 |
| `app/i18n/{zh-TW,en}/messages.json`                             | 修改 | 三個錯誤的訊息鍵                                                                                                                                                                                                                                        |
| `alembic/versions/<rev>_create_account_registration_request.py` | 新增 | 建 `account_registration_request`，見 [§資料模型異動](#資料模型異動)                                                                                                                                                                                    |

### 元件清單

| 元件                               | 層                 | 職責                                                                                                                                                                                                           |
| :--------------------------------- | :----------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `create_registration`              | Router             | 依賴 `require_self_registration`（沒有設定寄信服務就丟 `409`；body 是可解析的 JSON 時先回 `409`；JSON 解析失敗仍是 `422`，同樣什麼都不寫）；回 `202` 與 envelope。不讀登入身分                                 |
| `create_registration_verification` | Router             | 組 `SourceInfo`、讀這一台現有的 refresh cookie（可能沒有）交給 service；成功時經 `SessionCookies.set_session` 發三個 cookie（蓋掉舊的）、加 `Location: /api/v1/current-session`，回 `201`                      |
| `RegistrationService.submit`       | Service            | 送出的整條路；擁有送出的交易，commit 之後才排信（B4）；排信失敗時開補償交易刪掉剛寫的那筆                                                                                                                      |
| `RegistrationService.verify`       | Service            | 點連結的整條路；擁有點連結的交易；呼叫 `SessionService.start` 與 `end_on_this_device`（都不 commit）後自己 commit                                                                                              |
| `RegistrationPolicy`               | Service（值物件）  | 會被待決問題改掉的值集中在這裡：連結有效期、再送出是否作廢舊連結、送出次數上限與時間窗、過期列保留多久；建構時檢查「保留時間涵蓋次數時間窗」                                                                   |
| `RegistrationMailComposer`         | Service            | 組「驗證信」與「已有帳號說明信」兩種 `MailMessage`，每封都是**中英雙語**（同一封信先繁體中文、後英文），以及信中連結 `{PUBLIC_BASE_URL}/account/verify-email#token=<raw>`；兩種信的 `kind` 都是 `registration` |
| `RegistrationRequestRepository`    | Repository         | 只查與寫，不 commit；「使用」是單一條件式 `UPDATE ... WHERE`，以 rowcount 判斷誰搶到；次數以 `COUNT` 查                                                                                                        |
| `UserRepository`                   | Repository         | 沿用 `get_by_email`、`add`                                                                                                                                                                                     |
| `SessionService`                   | Service            | 沿用 `start`；新增 `end_on_this_device`                                                                                                                                                                        |
| `MailService.enqueue`              | 入口 `app/mail`    | 沿用；排入背景寄送（#756 clarification Q1），佇列不可用時丟 `MailQueueUnavailableError`                                                                                                                        |
| `PasswordHasher`                   | core               | 沿用 `hash`；兩條路都雜湊一次                                                                                                                                                                                  |
| `AccountRegistrationRequest`       | Model              | 新表 `account_registration_request`                                                                                                                                                                            |
| `RegistrationRequest`              | Schema（request）  | `name`、`email`、`password`；確認密碼**不送到後端**（字典 §`account` 組不進表的推導值：確認密碼是暫時輸入）                                                                                                    |
| `RegistrationAcceptedData`         | Schema（response） | 只有 `email`（正規化後的值），兩條路相同                                                                                                                                                                       |
| `RegistrationVerificationRequest`  | Schema（request）  | 只有 `token`                                                                                                                                                                                                   |

### Class Diagram

Model 只畫屬性；這張表沒有 FK，也沒有被任何表參照，關聯以 ER 為準。既有類別（`UserRepository`、`SessionService`、`MailService`、`PasswordHasher`）只畫本次用到或新增的方法。

```mermaid
classDiagram
  direction LR
  class AccountRouter {
    <<router>>
    +create_registration(request, body RegistrationRequest, _ None, service RegistrationService) ApiResponse~RegistrationAcceptedData~
    +create_registration_verification(request, response, body RegistrationVerificationRequest, service RegistrationService) ApiResponse~SessionData~
  }
  class require_self_registration {
    <<dependency>>
    +require_self_registration(request Request) None
  }
  class RegistrationService {
    <<service>>
    -_db AsyncSession
    -_policy RegistrationPolicy
    +submit(name str, email str, password str, now datetime) RegistrationAcceptedData
    +verify(raw_token str, source SourceInfo, now datetime, replaced_refresh str | None) IssuedSession
  }
  class RegistrationPolicy {
    <<value object>>
    +link_ttl timedelta
    +supersede_previous bool
    +max_per_window int | None
    +window timedelta
    +retention_after_expiry timedelta
    +expires_at(now datetime) datetime
  }
  class RegistrationMailComposer {
    <<service>>
    -_public_base_url str
    +link_for(raw_token str) str
    +verification(to str, name str, link str) MailMessage
    +existing_account(to str) MailMessage
  }
  class RegistrationRequestRepository {
    <<repository>>
    +add(row AccountRegistrationRequest) None
    +get_by_token_hash(token_hash str) AccountRegistrationRequest | None
    +count_since(normalized_email str, since datetime) int
    +use_if_usable(request_id UUID, now datetime) bool
    +delete(request_id UUID) None
    +invalidate_open_for_email(normalized_email str, now datetime) int
    +purge_expired(before datetime) int
  }
  note for RegistrationRequestRepository "invalidate_open_for_email：WHERE email = :e AND used_at IS NULL AND invalidated_at IS NULL，不看 expires_at（過期未用的列仍佔部分唯一索引）"
  class UserRepository {
    <<repository>>
    +get_by_email(normalized str) User | None
    +add(user User) None
  }
  class SessionService {
    <<service>>
    +start(user User, source SourceInfo, now datetime) IssuedSession
    +end_on_this_device(raw_refresh str, now datetime) None
  }
  class MailService {
    <<entry app/mail>>
    +enqueue(message MailMessage) MailDispatch
  }
  class PasswordHasher {
    <<core>>
    +hash(raw str) str
  }
  class AccountRegistrationRequest {
    <<model>>
    +id UUID
    +email str
    +name str
    +hashed_password str
    +token_hash str
    +expires_at datetime
    +used_at datetime | None
    +invalidated_at datetime | None
    +created_at datetime
  }
  class RegistrationRequest {
    <<schema request>>
    +name str
    +email str
    +password str
  }
  class RegistrationAcceptedData {
    <<schema response>>
    +email str
  }
  class RegistrationVerificationRequest {
    <<schema request>>
    +token str
  }
  AccountRouter --> require_self_registration : Depends
  AccountRouter --> RegistrationService : Depends
  RegistrationService --> RegistrationPolicy
  RegistrationService --> RegistrationMailComposer
  RegistrationService --> RegistrationRequestRepository
  RegistrationService --> UserRepository
  RegistrationService --> SessionService
  RegistrationService --> MailService
  RegistrationService --> PasswordHasher
  RegistrationRequestRepository --> AccountRegistrationRequest
  AccountRouter ..> RegistrationRequest
  AccountRouter ..> RegistrationAcceptedData
  AccountRouter ..> RegistrationVerificationRequest
```

`require_self_registration` 與 `get_registration_service` 都在 `service/registration.py`；router 只 import `service` 與 `schemas`（import-linter「Routers do not use the data layer」）。`MailService` 從 `request.app.state.mail_service` 取得，`public_base_url` 從 `request.app.state.settings` 取得，都由依賴工廠注入，service 不讀 `app.state`。次數上限直接以 `RegistrationRequestRepository.count_since` 計，不另設協定或計數表（理由見技術待決 T7）。

### 送出：步驟與交易

`RegistrationService.submit` 的固定順序（兩條路逐步相同，`*` 標出只有內容不同的步驟）：

| # | 步驟 | 已有帳號 | 沒有帳號 |
| :-- | :--- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :---------------------------------------------------------------- | :----------------------------- |
| 0 | `require_self_registration`：`settings.mail_configured()` 為否 → `409 ACCOUNT_REGISTRATION_UNAVAILABLE`；body 是可解析的 JSON 時先回 `409`；JSON 解析失敗仍是 `422`，同樣什麼都不寫（FastAPI 先解析 JSON 才跑依賴） | 同 | 同 |
| 1 | schema 驗證（`422`）；Email 在 validator 內經 `normalize_email`，超過 254 字元也是 `422` | 同 | 同 |
| 2 | `purge_expired(now - retention_after_expiry)`：刪掉早已過期的請求列（與這個 Email 無關） | 同 | 同 |
| 3 | `UserRepository.get_by_email(normalized)` | 有列 | 沒有列 |
| 4 | `PasswordHasher.hash(password)`：**兩條路都真的雜湊一次** | 同 | 同 |
| 5 | `count_since(normalized, now - window)` ≥ `max_per_window` → **被擋**：不寫、不寄，直接到第 10 步（待決 #8） | 同 | 同 |
| 6 | `supersede_previous` 為真時 `invalidate_open_for_email(normalized, now)`（待決 #4）：`WHERE email = :e AND used_at IS NULL AND invalidated_at IS NULL`，**不看 `expires_at`**（已過期但未用的列仍佔著部分唯一索引 `(email) WHERE used_at IS NULL AND invalidated_at IS NULL`，不作廢會讓下一筆 INSERT 撞索引） | 同 | 同 |
| 7 | `new_opaque_token()`、`add(AccountRegistrationRequest(...))`、commit：**兩條路都寫一列**（技術待決 T2） | 同 | 同 |
| 8\* | `RegistrationMailComposer` 組信 | `existing_account(to)`：說明已有帳號，**不帶連結**（待決 #1、#2） | `verification(to, name, link)` |
| 9 | `MailService.enqueue(message)` | 同 | 同 |
| 10 | 回 `RegistrationAcceptedData(email=normalized)` → router 回 `202` | 同 | 同 |

例外與邊界：

- 第 7 步撞到部分唯一索引（兩個請求幾乎同時用同一個 Email 送出，PostgreSQL 才會發生；SQLite 的寫入本來就序列化）→ rollback，整個第 6–7 步重做一次；第二次仍撞到就當成內部錯誤（`500`），不另設碼
- 第 9 步丟 `MailQueueUnavailableError` → 開一筆補償交易 `delete(新列 id)`、commit → 丟 `RegistrationQueueUnavailableError`（`503 ACCOUNT_REGISTRATION_QUEUE_UNAVAILABLE`）。兩條路失敗得一模一樣（待決 #6）。刪掉而不是作廢，所以沒寄出的那次不算進次數；第 6 步已作廢的舊連結**不復原**（技術待決 T6、T14）
- 第 9 步回 `NOT_CONFIGURED`：第 0 步已擋，只有設定在兩步之間被換掉才會發生；比照佇列不可用處理（補償、`503`），不寫進 `record_unsent_link`——01-02 Q10 第 3 條要求沒有設定時不記待驗證的請求，所以也不把連結交給部署者
- 寄送最終失敗（worker 端重試用盡）不回報給這個請求，畫面照樣「驗證信已寄出」（待決 #7）；本設計不追蹤每封信的結果

### 點連結：步驟與交易

`RegistrationService.verify` 在一筆交易裡：

1. `get_by_token_hash(hash_token(raw_token))`；查不到 → `LinkUnusableError`
2. `use_if_usable(id, now)`：`UPDATE account_registration_request SET used_at = :now WHERE id = :id AND used_at IS NULL AND invalidated_at IS NULL AND expires_at > :now`；rowcount 不是 1 → `LinkUnusableError`（過期、已用過、已作廢不分原因，規格 01-03 Q2）
3. `UserRepository.get_by_email(row.email)` 有列 → `LinkUnusableError`（待決 #5：不建第二個帳號、不登入既有帳號）
4. `UserRepository.add(User(email=row.email, name=row.name, hashed_password=row.hashed_password, role="user", is_active=True))`、flush；`users.email` 唯一限制撞到（兩條連結幾乎同時被點）→ 接住 `IntegrityError`、rollback → `LinkUnusableError`
5. `invalidate_open_for_email(row.email, now)`：同一個 Email 其餘未用的請求一律作廢，條件同送出 step 6（不看 `expires_at`）（待決 #4；不論 `supersede_previous`，帳號一旦建立，其餘連結都不能再用）
6. `replaced_refresh` 不是空值時 `SessionService.end_on_this_device(replaced_refresh, now)`：撤銷這一台原本那段登入狀態（寫 `revoked_at`、不寫 `logged_out_at`；查不到或已失效就什麼都不做）（待決 #9）
7. `SessionService.start(user, source, now)`（flush、不 commit）
8. commit → 回 `IssuedSession` → router 發 cookie（蓋掉舊的三個）、回 `201`

**不檢查** `mail_configured()`：已寄出的連結在寄信服務被拿掉後照常可用（規格 01-02 Q10 第 4 條、§註冊頁 說明第 3 點）。

`LinkUnusableError` 在步驟 1–4 任一處丟出都會 rollback 整筆交易，所以第 2 步的 `used_at` 只在帳號真的建立時才留下；連結不能用時也**不動**這一台原本的登入狀態與 cookie。

### 防止從回應或時間推知帳號是否存在

規格 01-02 §驗證信已寄出 第 2 條、§卡控機制「Email 已經有人使用」與 01-05 §Email 的識別規則 要求兩條路**畫面一樣**；本設計再把「回應一樣」與「花的時間一樣」都做到：

| 面向             | 做法                                                                                                                                                                          |
| :--------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| HTTP 狀態與 body | 兩條路都是 `202`，`data` 都只有正規化後的 `email`；錯誤也相同（`409`、`422`、`503` 都與帳號是否存在無關）                                                                     |
| 工作量           | 上表第 2–9 步逐步相同：同一次 `SELECT users`、同一次 argon2id 雜湊、同一次 `COUNT`、同一次 `INSERT` 與 commit、同一次排信；差別只在第 8 步組哪一封信（純字串組裝）            |
| 寄信             | 兩條路都排入背景寄送，寄信服務的網路延遲不在回應時間裡（#756 clarification Q4 的理由）；Lite 層 `CELERY_TASK_ALWAYS_EAGER` 時寄送在請求內同步發生，但兩條路都寄一封，仍相同   |
| 紀錄             | 兩種信的 `kind` 都是 `registration`，寄信紀錄（`mailId`、`kind`、`outcome`）看不出是哪一封；收件者與連結本來就不進紀錄（`mail-delivery`）                                     |
| 錯誤路徑         | 佇列不可用時兩條路都在第 9 步失敗、都做同一個補償                                                                                                                             |
| 次數上限         | 被擋時兩條路都在第 5 步停下（已雜湊過）、照樣回 `202`。被擋與沒被擋的時間不同，但它透露的只是「這個 Email 一小時內被送出過 5 次」，與帳號是否存在無關                         |
| 測試             | 不量牆鐘時間（CI 上不穩定）；改以替身斷言兩條路的呼叫序列相同：`hash` 一次、`count_since` 一次、`add` 一次、commit 一次、`enqueue` 一次，回應 body 位元組相同（技術待決 T10） |

### 連結權杖

| 項目           | 做法                                                                                                                                                                                                                                                                                                                                                                                 |
| :------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 產生           | `app/core/tokens.py` 的 `new_opaque_token()`（256 位元、URL-safe 43 字元），沿用 refresh token 的做法                                                                                                                                                                                                                                                                                |
| 儲存           | 只存 `hash_token(raw)`（SHA-256 hex，`char(64)`、唯一）；原文只出現在信裡，不寫資料庫、不寫紀錄。輸入是 256 位元亂數，所以單純雜湊就夠（與 refresh token 同一個理由）                                                                                                                                                                                                                |
| 一次性         | 「使用」是單一條件式 `UPDATE`，rowcount 為 1 才算搶到；兩個分頁同時點同一條連結，只有一個建立帳號，另一個拿到 `LinkUnusableError`。兩種資料庫行為相同                                                                                                                                                                                                                                |
| 有效期         | `RegistrationPolicy.link_ttl`，定案 30 分鐘（待決 #3 已決議，比照 01-03）；畫面與信都不寫有效期（規格 01-02 §驗證信已寄出）                                                                                                                                                                                                                                                          |
| 作廢           | `invalidated_at`；兩種來源：同一 Email 再送出（`supersede_previous`，定案為真，待決 #4 已決議）、帳號建立後其餘連結。排信失敗的那一列直接刪掉，不作廢                                                                                                                                                                                                                                |
| 放在網址的哪裡 | `{PUBLIC_BASE_URL}/account/verify-email#token=<raw>`：權杖放在 **fragment**，瀏覽器不會把它送到前端的靜態主機或反向代理，也不會出現在 `Referer`；落地頁讀出後以 JSON body 呼叫 `createRegistrationVerification`，並清掉網址上的 fragment。用寫入而不是 `GET` 消耗連結，信箱的連結掃描器預先打開網址也不會用掉它（與 `ui-design.md` 一致）。路徑以 `ui-design.md` 為準（技術待決 T4） |

### 兩種信

`RegistrationMailComposer` 只組內容；字面由實作時依下列骨架寫，`design.md` 或 tasks 可以再調整，但不得加入下表「不得出現」的東西。

| 項目         | 驗證信                                                                                                 | 已有帳號說明信                                                                                                                |
| :----------- | :----------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------- |
| 語言         | 同一封信先繁體中文、後英文（待決 #1，維護者回答一律中英雙語）；`createRegistration` 因此不需要語言參數 | 同                                                                                                                            |
| 主旨（草稿） | 「完成你的 Label Suite 註冊 / Complete your Label Suite registration」                                 | 「你的 Label Suite 帳號 / Your Label Suite account」                                                                          |
| 內文要點     | 稱呼姓名；點連結完成註冊、帳號在那時才建立；沒有送出過就忽略這封信                                     | 這個 Email 已經有帳號，可以直接登入，忘記密碼可以重設；沒有送出過就忽略這封信。**不帶任何連結**（01-03 的申請頁還沒有，#724） |
| 不得出現     | 有效期（規格 01-02 §驗證信已寄出 刻意不提）、帳號狀態、任何內部識別碼                                  | 帳號狀態（停用、只連 Google，待決 #2 一律同一封）、送出者填的姓名與密碼、任何內部識別碼                                       |
| 格式         | 純文字必填；HTML 由固定骨架加跳脫後的姓名與連結組成（Hard Rule 9），姓名只出現在驗證信                 | 純文字與 HTML，沒有使用者輸入的值                                                                                             |
| 放哪裡       | 字面放 `service/registration_mail.py` 的常數，不進 `messages.json`（技術待決 T11）                     | 同                                                                                                                            |

### 信中連結的對外網址

#756 clarification Q6 決定由第一個寄連結的功能引入，本次就是。

| 項目             | 提案                                                                                                                                                                          |
| :--------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 環境變數         | `PUBLIC_BASE_URL`，放在 `Settings`（API 層）；worker 不需要，因為連結在 API 組好、寄信入口只寄組好的內容                                                                      |
| 格式             | `http(s)://host[:port]`，可帶路徑前綴（部署在子路徑時），不帶查詢字串、fragment、帳密；結尾的 `/` 去掉；不得含 CR、LF。不合格 → `ConfigError`，訊息只點名變數、不回顯值（S9） |
| 與寄信設定的關係 | `mail_configured()` 為真而 `PUBLIC_BASE_URL` 沒設 → 啟動時 `ConfigError`（fail loud，否則會寄出連不到的連結）；沒設定寄信服務時可以不設                                       |
| 誰用             | `RegistrationMailComposer.link_for`；01-03（#724）、01-04（#727）、06-01（#728）之後沿用                                                                                      |
| 文件             | `.env.example`、兩份 compose、本機開發文件與 `runtime-config` spec 要一起改（由 tasks 列出）                                                                                  |

是否強制、Lite 層要不要預設值，列為技術待決 T3。

### 註冊請求的狀態

每一列只會從「可用」走到三個終點之一；狀態是推導值，不存狀態欄（與字典的 `account_password_token` 同一個理由：稽核要分得出原因，畫面不分）。

```mermaid
stateDiagram-v2
  [*] --> 可用: submit 寫入（used_at、invalidated_at 皆空，expires_at 在未來）
  可用 --> 已使用: verify 搶到 use_if_usable 且帳號建立成功（寫 used_at）
  可用 --> 已作廢: 同一 Email 再送出／同一 Email 的帳號已建立（寫 invalidated_at）
  可用 --> [*]: 排信失敗的補償（整列刪除）
  可用 --> 已過期: now >= expires_at（不寫任何欄）
  已使用 --> [*]: purge_expired（過期滿保留期後刪除）
  已作廢 --> [*]: purge_expired
  已過期 --> [*]: purge_expired
```

三個終點對使用者都是同一句「連結無法使用，請重新申請」（規格 01-02 §註冊成功、01-03 Q2）。保留期 `retention_after_expiry` 定案 30 分鐘：列從送出起活 `link_ttl + retention_after_expiry` = 60 分鐘，剛好涵蓋次數上限的一小時時間窗；`RegistrationPolicy` 建構時檢查 `link_ttl + retention_after_expiry >= window`，否則丟 `ValueError`，避免清除把還要計數的列刪掉。

### 交易邊界與 session 生命週期

| 項目           | 做法                                                                                                                                                       |
| :------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------- |
| API 的 session | 每個請求一個 async session（`get_db`），由 `RegistrationService` 擁有交易並 commit；Repository 不 commit（B4）                                             |
| 送出           | 一筆交易：purge、查帳號、計次、作廢舊列、寫新列，commit；**commit 之後**才 `enqueue`（B4）。排信失敗時另開一筆補償交易；被次數上限擋下時 commit 只含 purge |
| 點連結         | 一筆交易：使用、建帳號、作廢其餘列、撤銷這一台舊的登入狀態、開始新的登入狀態，commit 一次；任何一步失敗整筆 rollback                                       |
| worker         | 沿用 `send_mail`，**不開資料庫連線**；本次不新增 task，worker 的 sync session 不受影響                                                                     |
| 雙資料庫       | 條件式 `UPDATE`、`COUNT`、唯一與部分唯一索引在 SQLite 與 PostgreSQL 行為相同；SQLite 的寫入本來就序列化，PostgreSQL 預設 READ COMMITTED 下由唯一限制擋重複 |
| 次數的競態     | `COUNT` 與 `INSERT` 之間沒有鎖：PostgreSQL 上同一個 Email 幾乎同時的幾次送出可能多寄一封。接受，不加鎖（技術待決 T14）                                     |

### 待決問題怎麼落在設計上

| system-analysis 待決    | 決議（clarification／01-02 題號）                                                    | 落在哪裡                                                        | 參數或分支                                                                                                           | 定案值                      |
| :---------------------- | :----------------------------------------------------------------------------------- | :-------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------- | :-------------------------- |
| #1 信的內容與語言       | 已決議：一律中英雙語（Q6／01-02 Q16）                                                | `RegistrationMailComposer`                                      | 若改成依頁面語言，`submit` 加一個 `locale` 參數、由 router 傳入已解析的請求語系，不新增 request 欄位                 | 雙語，`submit` 沒有語言參數 |
| #2 「已有帳號」的範圍   | 已決議：一律寄說明信（Q2／01-02 Q12）                                                | 第 3 步與第 8 步                                                | `get_by_email` 找到任何一列都算（含停用、只連 Google）；要分別說明時只在 `existing_account` 內分支，送出的工作量不變 | 一律同一封說明信            |
| #3 連結有效期           | 已決議：比照 01-03，30 分鐘、單次（Q1／01-02 Q11）                                   | `RegistrationPolicy.link_ttl`                                   | 一個 `timedelta`                                                                                                     | 30 分鐘                     |
| #4 再送出是否作廢舊連結 | 已決議：再送出作廢舊連結；帳號建立後其餘失效（Q1／Q11）                              | `RegistrationPolicy.supersede_previous`；另影響一個索引         | 一個布林；為真時資料庫加部分唯一索引 `(email) WHERE used_at IS NULL AND invalidated_at IS NULL`，為假時拿掉這個索引  | 真                          |
| #5 點連結時已有帳號     | 已決議：視為連結無法使用（Q3／01-02 Q13）                                            | `verify` 第 3 步                                                | 一個分支                                                                                                             | 連結不能用                  |
| #6 佇列不可用           | 已決議：顯示「平台暫時沒有回應，請稍後再試。」，兩條路一致（Q7、Q8／01-02 Q17、Q18） | `submit` 第 9 步的例外                                          | `503 ACCOUNT_REGISTRATION_QUEUE_UNAVAILABLE` 加補償；前端當成「平台暫時沒有回應，請稍後再試。」                      | `503`                       |
| #7 背景寄送最終失敗     | 已決議：不通知（Q7／Q17）                                                            | 不追蹤                                                          | —                                                                                                                    | 不通知、不重寄              |
| #8 送出次數上限         | 已決議：每小時 5 次，超過靜默不寄（Q4／01-02 Q14；01-05 同步）                       | `RegistrationPolicy.max_per_window`、`window`；`submit` 第 5 步 | `max_per_window = None` 時不限                                                                                       | 5 次、1 小時                |
| #9 已登入的人點連結     | 已決議：照常處理，新登入取代目前的（Q5／01-02 Q15；D11 不記登出）                    | `verify` 第 6 步；前端落地頁不包「已登入就導走」                | `replaced_refresh` 為空就跳過；若改成「直接前往儀表板」，只改前端守門，後端不必動                                    | 撤銷這一台舊的、發新的      |
| #10 稽核紀錄            | 已定案：不留稽核紀錄（D1）                                                           | `verify` 第 8 步之前                                            | 一個插入點；目前不寫                                                                                                 | 不寫                        |
| #11 E2E 的寄信替身      | 已定案：非正式層可覆寫寄信服務位址（D2）                                             | 測試部署                                                        | 見技術待決 T9：`RESEND_API_BASE_URL` 只在非正式層可覆寫                                                              | 已定案                      |
| #12 Q&A 舊措辭          | 已決議：修正（Q9／01-02 Q19）                                                        | 不影響後端                                                      | —                                                                                                                    | —                           |
| #13 按鈕文字            | 已決議：「重新註冊」（Q9／Q19）                                                      | 不影響後端                                                      | —                                                                                                                    | —                           |

## 關鍵情境

下面每張圖的標題是規格 01-02「驗收標準」的 Scenario 名稱。只畫後端參與的情境；純前端的（欄位錯誤顯示、語言切換、密碼顯示切換、說明卡畫面）不畫。參與者到 Router 回傳回應為止。

### Scenario: 送出成功顯示驗證信已寄出

Email 尚無帳號的那一條路；同一張圖也涵蓋「送出表單不建立帳號」。

```mermaid
sequenceDiagram
  participant C as Client
  participant X as CsrfMiddleware
  participant R as create_registration
  participant G as require_self_registration
  participant S as RegistrationService
  participant Q as RegistrationRequestRepository
  participant U as UserRepository
  participant H as PasswordHasher
  participant M as RegistrationMailComposer
  participant E as MailService
  participant DB as 資料庫
  C->>X: POST /api/v1/registrations（JSON：name、email、password）
  X->>X: 沒有 access cookie 就不驗；有則驗 X-CSRF-Token
  X->>R: 交給路由
  R->>G: Depends
  G->>G: settings.mail_configured() 為真
  R->>R: RegistrationRequest 驗證（去空白、長度、Email 形狀、密碼規則、正規化後 ≤ 254）
  alt 欄位驗證失敗
    R-->>C: 422 VALIDATION_FAILED，errors 逐欄位
  end
  R->>S: submit(name, email, password, now)
  S->>Q: purge_expired(now - retention)
  Q->>DB: DELETE 過期滿保留期的列
  S->>U: get_by_email(normalized)
  U->>DB: SELECT users
  DB-->>U: 沒有列
  S->>H: hash(password)
  S->>Q: count_since(normalized, now - 1h)
  Q->>DB: SELECT COUNT(*)
  DB-->>Q: 小於 5
  S->>Q: invalidate_open_for_email(normalized, now)
  Q->>DB: UPDATE WHERE email=:e AND used_at IS NULL AND invalidated_at IS NULL（不看 expires_at） SET invalidated_at
  S->>Q: add(AccountRegistrationRequest：token_hash、hashed_password、expires_at)
  Q->>DB: INSERT
  S->>DB: commit（沒有建立 users 列）
  S->>M: verification(to, name, link_for(raw))
  M-->>S: MailMessage（中英雙語，kind=registration）
  S->>E: enqueue(message)
  E-->>S: QUEUED
  S-->>R: RegistrationAcceptedData(email)
  R-->>C: 202 成功外層，data.email
```

### Scenario: 已有帳號的 Email 看不出差別

已有帳號的那一條路：工作量與上一張逐步相同，只有組信那一步不同。

```mermaid
sequenceDiagram
  participant C as Client
  participant R as create_registration
  participant S as RegistrationService
  participant Q as RegistrationRequestRepository
  participant U as UserRepository
  participant H as PasswordHasher
  participant M as RegistrationMailComposer
  participant E as MailService
  participant DB as 資料庫
  C->>R: POST /api/v1/registrations（Email 已有帳號，含停用或只連 Google 的帳號）
  R->>S: submit(name, email, password, now)
  S->>Q: purge_expired(now - retention)
  S->>U: get_by_email(normalized)
  U->>DB: SELECT users
  DB-->>U: 一列
  S->>H: hash(password)（照樣雜湊，結果寫進請求列）
  S->>Q: count_since(normalized, now - 1h)
  S->>Q: invalidate_open_for_email(normalized, now)
  S->>Q: add(AccountRegistrationRequest)（照樣寫一列；權杖不會寄出）
  Q->>DB: INSERT
  S->>DB: commit
  S->>M: existing_account(to)（不帶連結）
  M-->>S: MailMessage（中英雙語，kind=registration）
  S->>E: enqueue(message)
  E-->>S: QUEUED
  S-->>R: RegistrationAcceptedData(email)
  R-->>C: 202 成功外層，與尚無帳號時位元組相同
```

### Scenario: 沒有設定寄信服務時繞過畫面的註冊被拒絕

```mermaid
sequenceDiagram
  participant C as Client（繞過畫面）
  participant R as create_registration
  participant G as require_self_registration
  participant S as RegistrationService
  participant DB as 資料庫
  C->>R: POST /api/v1/registrations（任意 body，包含不合格的）
  R->>G: Depends（先於 body 驗證錯誤的回報）
  G->>G: settings.mail_configured() 為否
  G-->>R: RegistrationUnavailableError
  R-->>C: 409 ACCOUNT_REGISTRATION_UNAVAILABLE（「目前不開放自行註冊」）
  Note over S,DB: service 沒有被呼叫：不雜湊、不寫請求列、不排信、不建立帳號
```

### Scenario: 送出後平台沒有回應

佇列不可用（待決 #6）。已有帳號與沒有帳號兩條路在這裡失敗得一樣。

```mermaid
sequenceDiagram
  participant C as Client
  participant R as create_registration
  participant S as RegistrationService
  participant Q as RegistrationRequestRepository
  participant E as MailService
  participant DB as 資料庫
  C->>R: POST /api/v1/registrations
  R->>S: submit(...)
  S->>Q: purge、查帳號、雜湊、計次、作廢舊列、add 新列
  S->>DB: commit
  S->>E: enqueue(message)
  E-->>S: MailQueueUnavailableError（Redis 連不上或逾時）
  S->>Q: delete(新列 id)
  Q->>DB: DELETE
  S->>DB: commit（補償交易）
  S-->>R: RegistrationQueueUnavailableError
  R-->>C: 503 ACCOUNT_REGISTRATION_QUEUE_UNAVAILABLE（「平台暫時沒有回應，請稍後再試。」）
```

### Scenario: 密碼不符組成規則

代表所有「繞過前端檢查直接送出」的欄位錯誤（姓名空白、超過 100 字、Email 形狀、密碼規則）：後端以同一套規則再驗一次。

```mermaid
sequenceDiagram
  participant C as Client
  participant R as create_registration
  participant G as require_self_registration
  participant S as RegistrationService
  C->>R: POST /api/v1/registrations（password 全是小寫）
  R->>G: Depends：mail_configured() 為真
  R->>R: RegistrationRequest 驗證：password_meets_policy 為否
  R-->>C: 422 VALIDATION_FAILED，errors[0].field = password，code = password_policy
  Note over S: service 沒有被呼叫，什麼都不寫
```

### Scenario: 點驗證連結後帳號才建立

同一張圖也涵蓋「點驗證連結後直接進儀表板」：回應帶三個 session cookie，前端導到儀表板。

```mermaid
sequenceDiagram
  participant C as Client（落地頁）
  participant X as CsrfMiddleware
  participant R as create_registration_verification
  participant S as RegistrationService
  participant Q as RegistrationRequestRepository
  participant U as UserRepository
  participant SS as SessionService
  participant DB as 資料庫
  C->>X: POST /api/v1/registration-verifications（JSON：token，取自網址 fragment）
  X->>R: 在放行清單，不驗 CSRF
  R->>R: RegistrationVerificationRequest 驗證（長度）；讀 refresh cookie（可能沒有）
  R->>S: verify(raw_token, source, now, replaced_refresh)
  S->>Q: get_by_token_hash(hash_token(raw))
  Q->>DB: SELECT account_registration_request
  DB-->>Q: 一列
  S->>Q: use_if_usable(id, now)
  Q->>DB: UPDATE SET used_at WHERE 未用、未作廢、未過期
  DB-->>Q: rowcount 1
  S->>U: get_by_email(row.email)
  DB-->>U: 沒有列
  S->>U: add(User：role user、is_active、hashed_password 取自請求列)
  U->>DB: INSERT users、flush
  S->>Q: invalidate_open_for_email(row.email, now)
  opt 這一台原本已登入（待決 #9）
    S->>SS: end_on_this_device(replaced_refresh, now)
    SS->>DB: UPDATE account_session SET revoked_at（不寫 logged_out_at）
  end
  S->>SS: start(user, source, now)
  SS->>DB: INSERT account_session、account_refresh_token（不 commit）
  S->>DB: commit
  S-->>R: IssuedSession
  R->>R: SessionCookies.set_session（三個 cookie）、Location: /api/v1/current-session
  R-->>C: 201 成功外層，data.user 只有 id、name、email、role
```

### Scenario: 寄信服務後來被拿掉時已寄出的連結仍可用

```mermaid
sequenceDiagram
  participant C as Client（落地頁）
  participant R as create_registration_verification
  participant S as RegistrationService
  participant DB as 資料庫
  Note over C,DB: 部署重啟後 RESEND_API_KEY、MAIL_FROM 已拿掉；getAuthOptions 回 selfRegistrationEnabled=false
  C->>R: POST /api/v1/registration-verifications（token）
  Note over R: 沒有掛 require_self_registration
  R->>S: verify(raw_token, source, now, replaced_refresh)
  S->>S: 不讀 mail_configured()；走與上一張相同的步驟
  S->>DB: 使用、建帳號、開始登入狀態、commit
  S-->>R: IssuedSession
  R-->>C: 201 成功外層並發三個 cookie
```

### Scenario: 驗證連結不能用時的訊息

```mermaid
sequenceDiagram
  participant C as Client（落地頁）
  participant R as create_registration_verification
  participant S as RegistrationService
  participant Q as RegistrationRequestRepository
  participant U as UserRepository
  participant DB as 資料庫
  C->>R: POST /api/v1/registration-verifications（token）
  R->>S: verify(raw_token, source, now, replaced_refresh)
  S->>Q: get_by_token_hash(hash)
  alt 查不到（權杖錯誤、已被清除）
    S-->>R: LinkUnusableError
  else 查到
    S->>Q: use_if_usable(id, now)
    alt rowcount 0（已過期、已用過、已作廢）
      S-->>R: LinkUnusableError
    else rowcount 1
      S->>U: get_by_email(row.email)
      alt 已有帳號（另一條連結先被點、或期間被邀請；待決 #5）
        S->>DB: rollback（used_at 不留下）
        S-->>R: LinkUnusableError
      end
    end
  end
  R-->>C: 400 ACCOUNT_LINK_UNUSABLE（「連結無法使用，請重新申請」），不發也不清 cookie、不說明原因
```

#### 落地頁重試（01-02 Q21）與重複的 POST

落地頁在「平台暫時沒有回應，請稍後再試。」時留著記憶體裡的同一個權杖，按「重試」會**再 POST 一次同樣的 body**。端點不需要為此特別處理，兩種結果都已被上面的圖涵蓋：

| 第一次 POST 的真實結果                       | 重試時後端看到的                                       | 重試回應                            | 畫面                                   |
| :------------------------------------------- | :----------------------------------------------------- | :---------------------------------- | :------------------------------------- |
| 請求根本沒到後端（連線失敗、佇列以外的逾時） | 權杖仍可用                                             | `201` 並發 cookie，與第一次相同流程 | 成功面板                               |
| 後端已處理完（已 commit）但回應遺失          | `used_at` 已寫、帳號已建立；`use_if_usable` rowcount 0 | `400 ACCOUNT_LINK_UNUSABLE`         | 「連結無法使用」面板，按鈕「重新註冊」 |

第二列是**可接受的結果**：規格 01-02 Q21 明寫「重試時連結已不能用」進連結無法使用面板；帳號其實已建立，使用者重新註冊會被判定為已有帳號，信裡說明改用登入。後端**不為此做冪等**（不保留第一次的 session 供重放）：重放會讓一個外洩的權杖多一條取得登入狀態的路，而且權杖是單次的規格就是要這個。第一次 POST 同時在途時重試的競態，由 `use_if_usable` 的條件式 `UPDATE` 擋下（只有一個 rowcount 1），晚到的回 `ACCOUNT_LINK_UNUSABLE`。

### Scenario: 兩人同時用同一個 Email 註冊

兩次送出各自得到「驗證信已寄出」；依待決 #4 的定案值，後一次送出讓前一條連結作廢，帳號最多一個。圖的後半是兩條連結都還可用時（`supersede_previous` 為假，或作廢之前就已點開）幾乎同時被點的最後防線。

```mermaid
sequenceDiagram
  participant A as Client A
  participant B as Client B
  participant RS as create_registration
  participant RV as create_registration_verification
  participant S as RegistrationService
  participant DB as 資料庫
  A->>RS: 送出（Email X）
  RS->>S: submit → 寫請求列 A
  RS-->>A: 202
  B->>RS: 送出（Email X）
  RS->>S: submit → invalidate_open_for_email(X) 作廢 A，寫請求列 B
  RS-->>B: 202
  A->>RV: 點 A 的連結
  RV->>S: verify(token A) → use_if_usable 回 0
  RV-->>A: 400 ACCOUNT_LINK_UNUSABLE
  B->>RV: 點 B 的連結
  RV->>S: verify(token B) → 建立帳號
  RV-->>B: 201 並發 cookie
  Note over S,DB: 最後防線：兩條都可用而同時被點時，晚 commit 的那一個撞到 users.email 唯一限制 → rollback → 400 ACCOUNT_LINK_UNUSABLE
```

### Scenario: 沒有設定寄信服務時已登入者開註冊頁前往儀表板

已登入的訪客（任何系統角色），不論有沒有設定寄信服務。後端**不新增**任何東西：前端註冊頁的守門以既有的 `getCurrentSession` 判斷已登入，直接導到儀表板，註冊頁的表單與說明卡都不渲染。

```mermaid
sequenceDiagram
  participant C as Client（註冊頁的路由守衛）
  participant G as get_current_principal
  participant R as get_current_session
  participant SS as SessionService
  participant DB as 資料庫
  C->>G: GET /api/v1/current-session（access cookie）
  G->>DB: AccountPrincipalLoader.load：SELECT account_session JOIN users
  alt 沒有可通行的登入狀態
    G-->>C: 401 AUTH_REQUIRED（前端留在註冊頁，再依 getAuthOptions 決定表單或說明卡）
  end
  G->>R: principal
  R->>SS: current(principal)
  SS-->>R: SessionData
  R-->>C: 200 成功外層（前端導到儀表板）
```

`createRegistration` 不讀登入身分：已登入的人若繞過畫面送出註冊，結果與訪客相同（建立的是那個 Email 的待驗證請求，不影響自己的帳號）。已登入的人點連結見上面「點驗證連結後帳號才建立」的 `opt` 段。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`

| 節                                  | 異動               | 摘要                                                                                                                                                                                                                                                   |
| :---------------------------------- | :----------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 模組一覽、預定模組與資料表歸屬      | 修改               | `account` 的端點欄加兩個 operationId；表的歸屬改成 43 張，`account` 組 8 張，逐表對照插入 `account_registration_request`；§待決 第 1 列的字典張數跟著改                                                                                                |
| `account` 開頭段與層表              | 修改               | 端點數由七個改成九個；Router 列加 `create_registration`、`create_registration_verification`；Repository 列加 `RegistrationRequestRepository`；Models 列加 `AccountRegistrationRequest`；Schemas 列加三個 schema                                        |
| `account` 的 `service/` 檔案表      | 新增兩列、修改三列 | 新增 `registration.py`、`registration_mail.py`；`errors.py` 改成十個錯誤；`session.py` 加 `end_on_this_device`；`seeder.py` 的 `password_meets_policy` 移到 `core/passwords.py`                                                                        |
| `account` 分層與類別                | 修改               | classDiagram 加 `RegistrationService`、`RegistrationPolicy`、`RegistrationMailComposer`、`RegistrationRequestRepository` 與它們到 `UserRepository`、`SessionService`、`MailService`、`PasswordHasher` 的依賴；`SessionService` 加 `end_on_this_device` |
| `account` 主要情境                  | 新增一張           | 「點驗證連結後帳號才建立」的序列圖（送出那幾張留在本 change，不進常駐文件）                                                                                                                                                                            |
| `account` Seeder 初始化指令         | 修改一句           | 「沒有任何端點能建立帳號」改成「沒有任何端點能建立系統管理員」                                                                                                                                                                                         |
| 後端基礎建設 › `core/` 各模組       | 修改               | `passwords.py` 加 `password_meets_policy`、`MAX_PASSWORD_LENGTH`；`email_identity.py` 加 Email 形狀規則；`csrf.py` 的放行清單改成五個                                                                                                                  |
| 後端基礎建設 › 設定                 | 修改               | `Settings` 加 `PUBLIC_BASE_URL` 與「寄信設定齊全時必填」的組合規則                                                                                                                                                                                     |
| 後端基礎建設 › 背景工作與寄信       | 修改一句           | 消費者加 `account` 模組的 `RegistrationService`（排入背景寄法、不呼叫 `record_unsent_link`）                                                                                                                                                           |
| 後端基礎建設 › 設定、背景工作與寄信 | 修改一句           | `RESEND_API_BASE_URL`：非正式層可覆寫的寄信服務位址（e2e 收信替身用；D2）                                                                                                                                                                              |
| 決策紀錄                            | 新增一列           | 依據本 change                                                                                                                                                                                                                                          |

## 資料模型異動

- 字典：`docs/diagrams/architecture/data-table-dictionary.mdx`
- ER：`docs/diagrams/architecture/database-schema.er.json`

字典已加 `account_registration_request` 一節、ER 已同步，`pnpm check:er` 通過。本節只摘要，欄位、限制與四格表以字典為準。

| 表                             | 異動                                                                         | 欄位／索引                                                                                                                                                                                                                                                                                                                  | 波及的表（依字典 FK 與被參照）                                                                              | Alembic migration 可逆                                                                                                                     | SQLite 與 PostgreSQL 的差異                                                                                                                                                                                                                                                                                               |
| :----------------------------- | :--------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `account_registration_request` | 新增（`account` 組第 8 張；字典總數 42 → 43 張、370 → 379 欄，單欄 FK 不變） | `id`、`email`、`name`、`hashed_password`、`token_hash`、`expires_at`、`used_at`、`invalidated_at`、`created_at`；唯一 `token_hash`；複合索引 `(email, created_at)`（計次）；索引 `expires_at`（清除）；部分唯一索引 `(email) WHERE used_at IS NULL AND invalidated_at IS NULL`（只在 `supersede_previous` 為真時，待決 #4） | 無：沒有 FK，也不被任何表參照；建立帳號時把 `email`、`name`、`hashed_password` **複製**到 `users`，不留參照 | 可逆：`downgrade` 直接 `drop_table`（含索引）；被刪掉的只有一小時內的待驗證請求，已建立的帳號在 `users` 不受影響，還沒點連結的人要重新送出 | 部分唯一索引兩邊都支援（`postgresql_where`、`sqlite_where`，與 `users.is_seeder` 相同寫法）；`CHECK length(name) BETWEEN 1 AND 100` 兩邊相同；時間欄用既有的 `UtcDateTime`；`uuid` 用 SQLAlchemy `Uuid`（PostgreSQL 原生 `uuid`、SQLite `CHAR(32)`）；沒有 JSON 欄；並發只差在 SQLite 寫入序列化、PostgreSQL 由唯一索引擋 |

字典同時改了：開頭的規模數字（43 張、379 欄）、§九個領域分組與 §二 的 `account` 張數（7 → 8）、§`account` 組不進表的推導值加「自行註冊請求的狀態」、附錄統計、§待決 加兩列（有效期、作廢與次數上限尚未寫進規格 01-02；過期列沒有全域清除排程），以及決策紀錄一列。ER 加同一張表並更新標題、摘要數字與 `account` 組的說明；它的表說明**不寫** `規格來源` 宣告行，因為帳號層依權威頁慣例不在規格頁的資料規劃入口列表，依據寫在各欄的來源。

資料欄位盤點 `data-field-inventory.mdx` **不改**：它的 §一 只收規格頁「資料欄位」逐列擷取的列，§二 的反推項是盤點當時的紀錄；待驗證請求不是 01-02 的畫面欄位，依據改寫在字典那一節。

## 權限檢查點

| 檢查                          | 在哪一層                                | 做法                                                                                                                                                                                                                        |
| :---------------------------- | :-------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 部署有沒有開放自行註冊        | Router 依賴 `require_self_registration` | 只掛在 `createRegistration`；讀 `settings.mail_configured()`，與 `getAuthOptions` 的 `selfRegistrationEnabled` 同一個判斷（01-02 §註冊頁 說明第 1 點）。`createRegistrationVerification` **不掛**（Q10 第 4 條）            |
| 授權四段（S3）                | 不適用                                  | 兩個端點都是登入前的動作，PRD §權限矩陣 管的是登入之後的功能，對不到任何一格（01-02 §使用角色）；不掛 `get_current_principal` 也不掛 `require_permission`，**沒有放寬任何矩陣格**                                           |
| 身分來源（S1）                | 點連結                                  | 送出不讀身分；點連結的「身分」就是連結權杖本身（只有收到信的人拿得到），成功後才由 `SessionService.start` 發 cookie，token 只在 httpOnly cookie（S2）。這一台原本的 refresh cookie 只用來撤銷它自己那段，不用來認定任何身分 |
| 系統角色                      | `RegistrationService.verify`            | 寫死 `role="user"`：request schema 沒有角色欄位，`extra="forbid"` 讓送 `role` 的請求回 `422`（01-02 Q9）                                                                                                                    |
| CSRF（S2）                    | `CsrfMiddleware`                        | `createRegistration` 照預設驗（帶 access cookie 時）；`createRegistrationVerification` 加進放行清單（技術待決 T5）                                                                                                          |
| 欄位遮蔽（S4）                | Schema                                  | 兩個回應都明列欄位：送出只回 `email`；點連結只回 `user.id`、`user.name`、`user.email`、`user.role`。`hashed_password`、`token_hash`、權杖原文、請求列的 `id`、帳號是否已存在，一律不在任何回應裡                            |
| 不透露 Email 狀態             | Service                                 | 見 [§防止從回應或時間推知帳號是否存在](#防止從回應或時間推知帳號是否存在)                                                                                                                                                   |
| 測試集答案隔離（Hard Rule 6） | 不適用                                  | 兩個端點都不讀任務、資料集、標記或答案；`app.mail` 在 import 圖上到不了業務模組。標記員在登入前也是訪客，拿到的回應同樣只有上面那幾欄                                                                                       |
| 任務設定驅動（Hard Rule 5）   | 不適用                                  | 註冊與任務類型無關；`kind=registration` 只是寄信紀錄的標籤，不是任務類型                                                                                                                                                    |

## 技術待決問題

本份新找出的技術問題，**T1–T14 全部已定案**（依上游建議，`clarification.md` Q12–Q14 與 D1–D16 留痕，2026-11-28）。「定案」欄是採用的做法，「依據」欄對到 clarification 的條目。

| #   | 依據 | 問題                                                                                                              | 影響                                                                                                                                                                                                                                                             | 定案                                                                                                                                                                                              |
| :-- | :--- | :---------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| T1  | Q12  | 送出的成功狀態碼用 `202` 還是 `201`？api-agent-rules A1 原本的成功碼是 `200`、`201`（帶 `Location`）、`204`       | `201` 要帶 `Location`，但待驗證請求沒有對外可讀的資源，而且「建立了東西」本身就暗示那個 Email 沒有帳號                                                                                                                                                           | **已定案：`202 Accepted` 加 envelope**；`api-agent-rules` A1 補一列 `202`（非同步受理、回應不揭露結果；tasks 排入），所以 `api-contract.md` 不再把它當例外                                        |
| T2  | Q13  | 已有帳號的那條路也寫一列待驗證請求，換取兩條路工作量相同；代價是存了一筆「別人替既有 Email 送出的姓名與密碼雜湊」 | 不寫的話少一次 `INSERT` 與 commit，在 SQLite 上可能差幾毫秒（fsync），多次取樣可分辨；寫了也讓兩條路的計次一致                                                                                                                                                   | 照本設計寫一列；權杖不會寄出、一小時內清除，不構成可用的憑證                                                                                                                                      |
| T3  | D3   | `PUBLIC_BASE_URL` 在寄信設定齊全時是否強制？Lite 層要不要預設值（例如取 `CORS_ALLOWED_ORIGINS` 唯一的那一個）？   | 不強制會寄出連不到的連結；給預設值會讓部署者不知道自己沒設                                                                                                                                                                                                       | 寄信設定齊全時強制，不給預設值；本機開發與 e2e 的 compose 直接設                                                                                                                                  |
| T4  | D4   | 驗證連結的前端路徑與權杖位置                                                                                      | 前端已有 `/account/register`；權杖放 query 會進靜態主機與代理的存取紀錄                                                                                                                                                                                          | 路徑 `/account/verify-email`（`ui-design.md` 已採用）；權杖放 fragment `#token=`，落地頁讀出後清掉                                                                                                |
| T5  | D5   | `createRegistrationVerification` 要不要進 CSRF 放行清單？                                                         | 不放行時，瀏覽器裡留著過期或屬於另一段登入狀態的 cookie，落地頁會拿到 `403 CSRF_FAILED`，已登入的人點連結（待決 #9 的回答是照常處理）尤其會遇到；放行的風險是「登入 CSRF」，但端點只收 JSON（必定觸發預檢、CORS allowlist 擋跨站），而且需要只有收信人才有的權杖 | 放行，理由與 `createSession` 相同；`createRegistration` 不放行（照預設）                                                                                                                          |
| T6  | D6   | 排信失敗時，第 6 步已作廢的舊連結要不要復原？                                                                     | 不復原：使用者重試前，先前那封信的連結已經不能用；復原要在補償交易裡反向更新，有競態                                                                                                                                                                             | 不復原；畫面要使用者重試，重試會寄出新連結                                                                                                                                                        |
| T7  | D7   | 次數上限的計數放哪裡？                                                                                            | 另建計數表或用 Redis 都要新東西，Redis 在 Lite 層沒有；而每次送出本來就寫一列                                                                                                                                                                                    | 直接 `COUNT` 這張表一小時內同 Email 的列，靠 `(email, created_at)` 索引；01-05 的登入鎖定（#726）另行設計，不與這裡共用                                                                           |
| T8  | D8   | `password_meets_policy` 從 `service/seeder.py` 移到 `core/passwords.py`                                           | schema 不能 import service（import-linter 的 layers 契約），而 request schema 要用同一條規則驗密碼                                                                                                                                                               | 移過去，`seeder.py` 與 `schemas.py` 都改 import；行為不變                                                                                                                                         |
| T9  | D2   | E2E 怎麼拿到驗證連結？（system-analysis 待決 #11 的技術面）                                                       | `ResendTransport` 的網址寫死 `https://api.resend.com/emails`，e2e 沒有替身可接                                                                                                                                                                                   | **已定案**：`mail-delivery` 修改，加 `RESEND_API_BASE_URL`，**只在非正式層可覆寫**（正式層設了就 `ConfigError`，compose 不允許）；e2e 起收信替身記下內容；Google 設定也齊全讓按鈕出現。tasks 明列 |
| T10 | D9   | 「兩條路花的時間一樣」怎麼驗？                                                                                    | 牆鐘時間在 CI 上不穩定，測了也會 flaky                                                                                                                                                                                                                           | 以替身斷言兩條路的呼叫序列與次數相同、回應 body 位元組相同；不做時間量測                                                                                                                          |
| T11 | D9   | 信件文案放哪裡？                                                                                                  | 後端的 `messages.json` 依請求語系選一種語言，而兩種信都是固定的中英雙語，放進去反而要兩邊各取一次                                                                                                                                                                | 字面放 `service/registration_mail.py` 的常數；HTML 以固定骨架加跳脫後的值組成（Hard Rule 9）                                                                                                      |
| T12 | D8   | 後端的 Email 形狀規則要和前端一字不差                                                                             | 規格只說「有 `@` 與網域」；Seeder 用 `[^@\s]+@[^@\s]+`。前後端不一致時，前端放行的值會被後端 `422`                                                                                                                                                               | 沿用 Seeder 的規則、一處定義在 `core/email_identity.py`；`ui-design.md` 的前端檢查照同一條                                                                                                        |
| T13 | Q14  | 過期請求的清除只在送出時順手做，沒有排程                                                                          | 長時間沒有人送出時，過期列（含密碼雜湊）會留著                                                                                                                                                                                                                   | 本次接受；全域排程併入字典 §待決 的清除排程一起決定                                                                                                                                               |
| T14 | D6   | 次數的邊角：排信失敗的那一次算不算？`COUNT` 與 `INSERT` 之間的競態要不要擋？                                      | 算進去的話，佇列故障時使用者重試五次就會被靜默擋一小時；若以「排除作廢列」來不算，被「再送出」作廢的列也就不算了，上限形同失效。競態：PostgreSQL 上同時送出可能多寄一封                                                                                          | 補償時整列刪除，所以沒寄出的那次自然不算，作廢列照算；競態接受，不加鎖                                                                                                                            |
