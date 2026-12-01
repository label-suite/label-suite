# System Design

本 change 服務 Issue #868「01-04（三）：換 Email」：在既有的 `account` 模組加上規格 01-04 §換 Email 的全部行為（送出新 Email、重新寄送、待驗證提示、點驗證連結換掉 Email），以及從 #726 移交的 `01-05-S15`、從 #724 移交的「換 Email 作廢一次性連結」。後端新增三個端點、一張表、一支每日清除，全部在 `account` 模組內，**沒有跨模組呼叫**。

需求依據讀的是本分支 `f1e8ef51` 的規格 01-04（`spec-writing` 已寫入 Q41–Q51 與 `01-04-S105`～`S135`）與規格 01-03 的 `01-03-S54`。三顆主按鈕靠右、「修改密碼」停用的已核可例外、`mutator.test.ts` 的偶發失敗與四處文案只在前端，後端不需要設計。

維護者在 Issue #868 兩次檢查點的裁定（已寫進規格）與它們對設計的意義：

| 裁定                                                                                   | 對設計的意義                                                                                                                                                                                     |
| :------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 有本地密碼的帳號，送出新 Email 前要輸入現有密碼，輸錯與改密碼、連結 Google 合計（Q45） | `EmailChangeService.submit` 沿用 `ReauthLimitService.verify_current_password`，同一個以登入狀態為範圍的鍵；沒有本地密碼時不問、不計數                                                            |
| 還沒過期的待驗證變更顯示在 Email 列下方，重新整理、換裝置也看得到（Q46）               | 待驗證變更存在資料庫、跨裝置；`getCurrentProfile` 回應多帶它（完整的新 Email 與重新寄送還要等幾秒），過期就不帶                                                                                  |
| 每個帳號每小時送出加重新寄送合計最多 5 次（Q47）                                       | `EmailChangeLimitService`：Redis 計數、鍵不含帳號識別碼、Redis 連不上時放行並寫 `WARNING`；被擋時什麼都不寫、不寄                                                                                |
| 改密碼、第一次設密碼、重設密碼、連結 Google 成功都取消待驗證的變更（Q48、`01-03-S54`） | 四個既有交易各多一步 `EmailChangeRequestRepository.delete_for_user`，與既有寫入同一筆 commit                                                                                                     |
| 落地頁沒有回應時可重試，重新整理不重送（Q49）                                          | 點連結的交易任何一步失敗都 rollback，連結照常可用；重試送同一個權杖                                                                                                                              |
| 在另一個帳號登入的瀏覽器點連結，只有換 Email 的帳號失效（Q50）                         | 撤銷的範圍是被換 Email 的帳號；回應只在這一台的 refresh cookie 屬於那個帳號時才清 cookie                                                                                                         |
| 別的帳號待驗證中的 Email、還沒完成的註冊都不算已被使用（Q51）                          | 送出時只比對 `users.email`；`pending_email` 不加唯一；點連結時再比一次                                                                                                                           |
| 管理員改 Email 或停用時取消（Q34，操作屬 #728）                                        | 取消做成 `EmailChangeRequestRepository.delete_for_user`，06-01 的程式也在 `account` 模組，屆時在自己的交易呼叫它；本次以直接改帳號 Email 加呼叫它驗使用者那一半（`S89` 部分驗證，見技術待決 T8） |

## 分層與類別

### 元件清單

標「沿用」的是 `main` 上已有、這次只呼叫不改的元件；標「修改」的是這次改動的既有元件；其餘是新增。`app/core/` 的元件依 `backend-modules.mdx` §`core/` 各模組。

| 層         | 元件                                                                                                                                                | 狀態         | 職責                                                                                                                                                                                                                                 |
| :--------- | :-------------------------------------------------------------------------------------------------------------------------------------------------- | :----------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| core       | `core.auth.get_current_principal`、`Principal`                                                                                                      | 沿用         | 授權第 1、2 步；身分只來自 httpOnly access cookie                                                                                                                                                                                    |
| core       | `core.authz.require_permission`、`AccessGrant`                                                                                                      | 沿用         | 送出新 Email 與重新寄送用 `account.profile.edit`（`router/profile.py` 的 `REQUIRE_EDIT`）；讀待驗證狀態跟著 `getCurrentProfile` 用 `account.profile.view`                                                                            |
| core       | `core.csrf.CSRF_EXEMPT_OPERATIONS`                                                                                                                  | 修改         | 加一條 `("POST", "/api/v1/email-change-verifications")`：點連結不需登入，連結本身是憑證，理由同既有的點註冊驗證連結                                                                                                                  |
| core       | `core.cookies.SessionCookies`                                                                                                                       | 沿用         | `read_refresh` 判斷這一台是誰、`clear` 清三個登入 cookie                                                                                                                                                                             |
| core       | `core.email_identity.normalize_email`、`email_has_valid_shape`                                                                                      | 沿用         | 新 Email 正規化、判形狀、254 字上限（規格 01-05 Q14）                                                                                                                                                                                |
| core       | `core.tokens.new_opaque_token`、`hash_token`                                                                                                        | 沿用         | 驗證連結的權杖與雜湊；資料庫只存雜湊                                                                                                                                                                                                 |
| core       | `core.tokens.TokenKeys`                                                                                                                             | 修改         | 五把用途金鑰變六把：加 `email_change_limit`（`HMAC-SHA256(AUTH_SECRET, "label-suite/email-change-limit/v1")`），只用來把帳號識別碼變成計數鍵                                                                                         |
| core       | `core.clock.utc_now`；`core.envelope.ok`；`core.errors.AppError`；`core.passwords.PasswordHasher`                                                   | 沿用         | 時間、成功外層、錯誤外層、現有密碼驗證                                                                                                                                                                                               |
| core       | `core.config.Settings.mail_configured()`、`public_base_url`                                                                                         | 沿用         | 部署有沒有寄信服務、信中連結的網址前綴                                                                                                                                                                                               |
| entry      | `app.mail.MailService.enqueue`、`MailMessage`、`DispatchStatus`、`MailQueueUnavailableError`                                                        | 沿用         | commit 之後排信；回報 `NOT_CONFIGURED` 或佇列收不下時由 service 還原                                                                                                                                                                 |
| entry      | `app.main.create_app`、`_attach_credentials`                                                                                                        | 修改         | 同一個 `RedisLoginFailureStore` 實例另放進 `app.state.email_change_limit_store`；不另開連線池                                                                                                                                        |
| entry      | `app.worker.DAILY_JOBS`                                                                                                                             | 修改         | 登記 `purge_email_change_requests`                                                                                                                                                                                                   |
| Router     | `router/profile.py`                                                                                                                                 | 修改         | 加 `create_email_change`、`create_email_change_resend`（都 `201`，`Location: /api/v1/current-profile`）；路由的 `dependencies` 依序掛 `REQUIRE_EDIT`、`require_email_change`，所以 `401`／`403` 先於 `409`，`409` 先於 body 的 `422` |
| Router     | `router/auth.py`                                                                                                                                    | 修改         | 加 `create_email_change_verification`（`204`，不需登入）：讀這一台的 refresh cookie 交給 service，service 回報屬於被換 Email 的帳號時清三個登入 cookie                                                                               |
| Service    | `EmailChangeService`、`EmailChangePolicy`、`pending_email_change`、`require_email_change`、`get_email_change_service`（`service/email_change.py`）  | 新增         | 送出新 Email 與重新寄送；擁有兩支的交易與排信後的還原；政策是 30 分鐘、60 秒                                                                                                                                                         |
| Service    | `EmailChangeVerificationService`、`EmailChangeVerified`、`get_email_change_verification_service`（`service/email_change_verification.py`）          | 新增         | 點連結換 Email；擁有那一筆交易                                                                                                                                                                                                       |
| Service    | `EmailChangeMailComposer`（`service/email_change_mail.py`）                                                                                         | 新增         | 組驗證信與連結 `{PUBLIC_BASE_URL}/account/verify-email-change#token=<權杖>`；只組內容                                                                                                                                                |
| Service    | `EmailChangeLimitService`、`EMAIL_CHANGE_LIMIT`、Protocol `WindowCounterStore`、`get_email_change_limit_service`（`service/email_change_limit.py`） | 新增         | 每個帳號每小時 5 次的固定時間窗計數                                                                                                                                                                                                  |
| Service    | `ReauthLimitService`                                                                                                                                | 沿用         | 現有密碼的嘗試次數，改密碼、開始連結 Google、送出新 Email 三處共用同一個鍵                                                                                                                                                           |
| Service    | `ProfileService`、`profile_data`                                                                                                                    | 修改         | `get`、`update` 收 `now`；回應多兩欄：`pendingEmailChange`、`emailChangeAvailable`                                                                                                                                                   |
| Service    | `PasswordChangeService.change`                                                                                                                      | 修改         | 同一筆交易多一步 `delete_for_user`（改密碼與第一次設密碼都走這裡）                                                                                                                                                                   |
| Service    | `PasswordLinkService.redeem`                                                                                                                        | 修改         | 同一筆交易多一步 `delete_for_user`（重設與受邀設定密碼）                                                                                                                                                                             |
| Service    | `GoogleLinkService.complete`                                                                                                                        | 修改         | 同一筆交易多一步 `delete_for_user`                                                                                                                                                                                                   |
| Service    | `GoogleLoginService`（自動連結那一支）                                                                                                              | 修改         | 自動連結的同一筆交易多一步 `delete_for_user`（技術待決 T3）                                                                                                                                                                          |
| Service    | `SessionService.revoke_all`                                                                                                                         | 沿用         | 撤銷被換 Email 帳號的全部登入狀態，不記登出                                                                                                                                                                                          |
| Service    | `AccountRetentionService`、`RetentionPolicy`                                                                                                        | 修改         | 加 `purge_email_change_requests`：分批刪過期的列，每批自己 commit                                                                                                                                                                    |
| Service    | `errors.py`                                                                                                                                         | 修改         | 加六個錯誤（見下方「錯誤」）；`LinkUnusableError` 沿用                                                                                                                                                                               |
| Repository | `EmailChangeRequestRepository`（`repository/email_changes.py`）、`EmailChangeSnapshot`                                                              | 新增         | 讀、取代、條件式重新寄送、還原、條件式用掉、取消；不 commit                                                                                                                                                                          |
| Repository | `UserRepository`                                                                                                                                    | 修改         | 加 `change_email_if_unchanged`：單一條件式 `UPDATE`，同時把 `credential_version` 加一                                                                                                                                                |
| Repository | `RedisLoginFailureStore`                                                                                                                            | 修改         | 加 `hit(key, limit, window_seconds)`：第二支 Lua，固定時間窗；錯誤同樣轉成 `LoginFailureStoreUnavailable`                                                                                                                            |
| Repository | `PasswordTokenRepository.invalidate_open_for_user`、`RefreshTokenRepository.get_with_session`                                                       | 沿用         | 換 Email 時作廢一次性連結；判斷這一台的 refresh cookie 屬於哪個帳號                                                                                                                                                                  |
| Repository | `RetentionRepository`、`purge_statements`                                                                                                           | 修改         | 加 `delete_email_change_requests(before, limit)` 與清除條件 `expires_at <= before`                                                                                                                                                   |
| Tasks      | `tasks.py`                                                                                                                                          | 修改         | 加 `purge_email_change_requests`，寫法同另外四支                                                                                                                                                                                     |
| Model      | `AccountEmailChangeRequest`                                                                                                                         | 新增         | 字典的表落地                                                                                                                                                                                                                         |
| Schema     | `schemas/fields.py` 的 `NormalizedEmail`                                                                                                            | 新增（抽出） | 從 `RegistrationRequest.email` 的驗證器抽出：去空白、1–320 字、正規化、254 字上限（`email_too_long`）、形狀（`email_shape`）；註冊與換 Email 共用                                                                                    |
| Schema     | `schemas/profile.py`                                                                                                                                | 修改         | 新增 `EmailChangeRequest`（`newEmail`、`currentPassword` 可省略）、`EmailChangeResendRequest`（空物件）、`PendingEmailChangeData`；`ProfileData` 加兩欄                                                                              |
| Schema     | `schemas/auth.py`                                                                                                                                   | 修改         | 新增 `EmailChangeVerificationRequest`（只有 `token`，形狀同 `RegistrationVerificationRequest`）                                                                                                                                      |

**新增共用元件搜過什麼（R1）。**

- `NormalizedEmail`：在 `backend/app` 搜 `normalize_email(`，正規化加形狀加長度的完整驗證只寫在 `schemas/auth.py` 的 `RegistrationRequest`（`PasswordResetRequest` 與 `LoginRequest` 故意不擋形狀與長度，不能共用）；換 Email 要的規則與註冊相同，所以抽成 `fields.py` 的 `Annotated` 型別，`RegistrationRequest` 改用它、行為不變。
- `EmailChangeLimitService` 與 `hit`：搜 `attempt`、`LoginFailureStore`、`count_since`，現有的次數機制有兩種。資料庫列數（`RegistrationRequestRepository.count_since`）要每次送出寫一列，而這張表每個帳號只有一列，數不出來；Redis 的 `attempt` 每次計入都把 TTL 重設成 `idle_seconds`，那是「最後一次之後多久」，不是「一小時內幾次」（技術待決 T2）。所以沿用同一個 store、同一個 Redis database 2、同一套錯誤轉換與假 store，只加一支固定時間窗的 Lua；不把 `LoginLockoutService` 或 `ReauthLimitService` 泛化，它們的鍵與錯誤語意不同。
- `EmailChangeMailComposer`：沿用 `RegistrationMailComposer` 的寫法（常數字面、`html.escape`、連結放 fragment），不共用類別：兩封信的字面、`kind` 與路徑都不同。
- 取消的掛點不另開 service：同模組的 service 直接呼叫 repository，與既有的 `PasswordTokenRepository.invalidate_open_for_user` 同一個做法（B1），不多一層包裝（R4）。
- 不加 `SessionService` 的方法：判斷「這一台是不是被換 Email 的帳號」只要讀一次 `RefreshTokenRepository.get_with_session`，`EmailChangeVerificationService` 直接用它；`service/session.py` 已有 430 行，不再加長。

**跨模組取用。** 本次讀寫的表全部歸 `account`（`users`、`account_session`、`account_password_token`、`account_refresh_token`、`account_email_change_request`，依 `backend-modules.mdx` §預定模組與資料表歸屬）。06-01 的程式也放 `account`（同一節的歸屬說明），所以 #728 呼叫取消時是模組內呼叫。**沒有跨模組呼叫，不加 `ignore_imports`**。規格 01-04 與 06-01 都沒有要求換 Email 寫稽核紀錄（system-analysis 待決問題 12），不碰 `audit_events`。權限檢查走 `core.authz.require_permission`。

### 為什麼這樣設計

| #   | 決定                                                                                                                                                                                                                                                                                                                                                                                                                                                  | 理由                                                                                                                                                                                                                                                                                                        |
| :-- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | `account_email_change_request` 以 `user_id` 為主鍵，只留目前那一列：送出新 Email 時刪掉舊列再加新列（`replace`）；重新寄送以條件式 `UPDATE` 換 `token_hash`、`expires_at`、`last_sent_at`；用掉、取消都刪列                                                                                                                                                                                                                                           | 「同時只一筆」由主鍵擋，兩種資料庫都不必靠部分索引；失效面板不分原因、規格也不要求歷程，所以不需要 `used_at`／`invalidated_at`；查不到權杖就是不能用。被蓋掉的舊連結因雜湊不在了而失效（`S32`、`S80`）                                                                                                      |
| D2  | 重新寄送的冷卻以 `last_sent_at` 判斷，寫成條件式 `UPDATE ... WHERE user_id = :u AND token_hash = :讀到的 AND expires_at > :now AND last_sent_at <= :now - 60 秒`；受影響列數 0 時重讀一次，沒有還沒過期的列丟 `404`，否則丟冷卻的 `429`                                                                                                                                                                                                               | 冷卻與「蓋掉前一封」在一個敘述內完成，兩個同時的重新寄送只會有一個寄出。冷卻從上一次寄信起算，送出新 Email 也會寫 `last_sent_at`，所以剛送出就按重新寄送也要等 60 秒（`S25`、`S107`）；送出另一個新 Email 不看冷卻（`S83`）                                                                                 |
| D3  | 送出的順序：`require_email_change`（`409`，不計數）→ 讀帳號 → 有本地密碼時 `verify_current_password`（`400`／`429`）→ `EmailChangeLimitService.admit`（`429`）→ 新 Email 等於目前的或 `users.email` 已有人用（`409`）→ 記下舊列 → `replace` 並 commit → 排信                                                                                                                                                                                          | 不開放時什麼都不碰；現有密碼錯的人不消耗換 Email 次數；次數在「已被使用」之前計，用「已被使用」逐一探查哪些 Email 有帳號也受每小時 5 次限制（技術待決 T1）                                                                                                                                                  |
| D4  | 排信在 commit 之後（B4）。`enqueue` 回 `QUEUED` 就完成；回 `NOT_CONFIGURED` 時另開交易 `restore` 後丟 `409 EmailChangeUnavailableError`；丟 `MailQueueUnavailableError` 時 `restore` 後丟 `503 EmailChangeQueueUnavailableError`。`restore` 只在那一列的權杖仍是這一次寫的時才動：送出前沒有列就刪掉，有就把四欄寫回送出前的值                                                                                                                        | 規格 Q23「寄不出不建立請求」與 Q43「這一次被拒時畫面改成沒有寄信服務的說明」都要求「什麼都沒發生」；還原讓前一封的連結也照常可用，重新寄送失敗不會把待驗證提示弄不見（技術待決 T4）。換 Email 次數不退還                                                                                                    |
| D5  | 點連結一筆交易：以 `take_if_usable` 條件式 `DELETE`（權杖相符、`expires_at > now`）用掉 → 讀帳號、啟用且未匿名化（`may_sign_in`）→ 新 Email 不等於目前的且 `users.email` 沒人用 → `change_email_if_unchanged` 條件式 `UPDATE users SET email, credential_version = credential_version + 1 WHERE id AND credential_version AND email` → `invalidate_open_for_user` → `revoke_all` → 讀這一台 refresh cookie 屬於誰 → commit。任何一步丟例外都 rollback | 一次性：兩個同時點同一條連結只有一個刪得到。Email、一次性連結、登入狀態要麼全部改、要麼全部不改（規格 01-05 §這些改動要麼全部生效）；rollback 讓那一列回來，落地頁的「重試」用同一條連結（Q49）。`credential_version` 加一沿用 #867 給本單的接縫，讓手上的 access token 在下一個請求就失效                  |
| D6  | 點連結的失敗：查不到、條件式 `DELETE` 沒搶到、帳號停用或匿名化、新 Email 等於目前的或已被占用、`users.email` 唯一限制撞到——一律 `400 ACCOUNT_LINK_UNUSABLE`；條件式 `UPDATE` 受影響列數 0（讀到之後帳號被改過）回 `409 ACCOUNT_UPDATE_CONFLICT`                                                                                                                                                                                                       | 失效面板不分原因（Q19、Q30）；寫入衝突不是連結的問題，連結還能用，前端當作「平台暫時沒有回應」給「重試」                                                                                                                                                                                                    |
| D7  | 點連結成功回 `204` 無 body；只有這一台送來的 refresh cookie 對得到被換 Email 帳號的登入狀態時，回應才清三個登入 cookie                                                                                                                                                                                                                                                                                                                                | 這一台是同一個帳號時直接回登入頁、不顯示被動登出的說明（Q29、`S76`）；登入著另一個帳號時不動它（Q50、`S132`）。`204` 是 envelope 的明文例外：成功沒有任何資料要回，前端只依狀態導向                                                                                                                         |
| D8  | 點連結不讀 `mail_configured()`                                                                                                                                                                                                                                                                                                                                                                                                                        | 寄信服務拿掉後已寄出的連結照常可用（Q22、`S28`）                                                                                                                                                                                                                                                            |
| D9  | 取消待驗證的變更是 `EmailChangeRequestRepository.delete_for_user(user_id)`，不 commit；改密碼、第一次設密碼、用連結重設或受邀設定密碼、個人設定連結 Google、Google 登入的自動連結都在各自既有的交易內呼叫，06-01 的改 Email 與停用之後也呼叫它                                                                                                                                                                                                        | 與那個改動同生同死：改密碼失敗，待驗證的變更也還在（規格 01-05 §這些改動要麼全部生效）。放在 repository 而不是另一個 service，因為呼叫端都在同一個模組，與作廢一次性連結同一個做法                                                                                                                          |
| D10 | 次數計數：`EmailChangeLimitService.admit(user_id)` 以 `email-change-limit:v1:` 加 `HMAC-SHA256(TokenKeys.email_change_limit, str(user_id))` 的十六進位為鍵，呼叫 store 的 `hit(key, 5, 3600)`：Lua 先讀，已滿就回 0 不計；否則 `INCR`，鍵沒有 TTL 時 `EXPIRE 3600`。回 0 丟 `429 EmailChangeLimitedError`；store 丟 `LoginFailureStoreUnavailable` 時放行，寫一行 `WARNING emailChangeLimit=unavailable excType=<類別>`，不含鍵、帳號與 store 位址    | 固定時間窗：從這一小時的第一次起算，滿 5 次之後最多等一小時（訊息「請 1 小時後再試」）。Redis 只存 HMAC，沒有帳號識別碼；連不上時放行與登入失敗鎖定、現有密碼次數同一個取捨（ADR-004 D7）                                                                                                                   |
| D11 | 讀待驗證狀態併在 `getCurrentProfile`：`pendingEmailChange` 是 `{ email, resendAvailableInSeconds }` 或 `null`（沒有列或已過期）；`emailChangeAvailable` 是部署有沒有寄信服務。送出與重新寄送成功時回同一個 `PendingEmailChangeData`                                                                                                                                                                                                                   | 重新整理、換裝置、從失效面板回來都看得到（Q46、`S117`）；剩餘秒數以後端時間算，前端只負責倒數（`S107`）。`emailChangeAvailable` 放在這裡而不是沿用 `getAuthOptions.selfRegistrationEnabled`：被 `409` 拒絕後前端重讀個人資料就拿到新狀態（Q43、`S111`），也不把換 Email 綁在自行註冊的語意上（技術待決 T5） |
| D12 | 新 Email 在 `pendingEmailChange.email` 與送出回應裡**完整**回給本人，是正規化之後的值                                                                                                                                                                                                                                                                                                                                                                 | 那是使用者自己剛輸入的位址（規格 01-04 §換 Email 第 3 條、ui-design 已決）；只回給本人。目前的 Email 仍只回遮蔽後的字串                                                                                                                                                                                     |
| D13 | 驗證信：只寄到新 Email，中英雙語、繁中在前，HTML 與純文字兩個版本，只有一條連結，不寫帳號狀態、不寫有效期，`kind` 是 `email_change`；問候用帳號的姓名（`html.escape`）                                                                                                                                                                                                                                                                                | 規格 Q36 與 01-02 Q16、01-03 Q18 同一套；舊 Email 不收任何信（`S91`）。字面見下方「驗證信」                                                                                                                                                                                                                 |
| D14 | 過期的列由每日工作 `purge_email_change_requests` 分批刪除（`expires_at <= 現在`，每批 500 列、各自 commit），不在請求內順手清                                                                                                                                                                                                                                                                                                                         | 過期的列沒有任何用途，卻存著還沒驗證過所有權的 Email；每個帳號最多一列，數量小，每天一次就夠。送出新 Email 本來就會刪掉自己的舊列                                                                                                                                                                           |

### Class Diagram

只畫這次新增或修改的類別與它們直接用到的既有類別；完整的 `account` 圖在 `backend-modules.mdx` §account。

```mermaid
classDiagram
  direction LR
  class ProfileRouter {
    <<router router/profile.py>>
    +get_current_profile(request, grant AccessGrant, service ProfileService) ApiResponse~ProfileData~
    +update_current_profile(request, body ProfileUpdateRequest, grant AccessGrant, service ProfileService) ApiResponse~ProfileData~
    +create_email_change(request, body EmailChangeRequest, grant AccessGrant, service EmailChangeService) ApiResponse~PendingEmailChangeData~
    +create_email_change_resend(request, body EmailChangeResendRequest, grant AccessGrant, service EmailChangeService) ApiResponse~PendingEmailChangeData~
  }
  class AccountRouter {
    <<router router/auth.py>>
    +create_email_change_verification(request, body EmailChangeVerificationRequest, service EmailChangeVerificationService) Response
  }
  class ProfileService {
    <<service 修改>>
    +__init__(db AsyncSession, *, policy EmailChangePolicy, email_change_available bool, users UserRepository | None, email_changes EmailChangeRequestRepository | None)
    +get(user_id UUID, now datetime) ProfileData
    +update(user_id UUID, name str, contact_info str, now datetime) ProfileData
  }
  class EmailChangeService {
    <<service email_change.py>>
    +__init__(db AsyncSession, *, policy EmailChangePolicy, reauth ReauthLimitService, limit EmailChangeLimitService, composer EmailChangeMailComposer | None, mail MailService, users UserRepository | None, requests EmailChangeRequestRepository | None)
    +submit(principal Principal, new_email str, current_password str | None, now datetime) PendingEmailChangeData
    +resend(principal Principal, now datetime) PendingEmailChangeData
  }
  class EmailChangeVerificationService {
    <<service email_change_verification.py>>
    +__init__(db AsyncSession, *, sessions SessionService, users UserRepository | None, requests EmailChangeRequestRepository | None, tokens PasswordTokenRepository | None, refresh_tokens RefreshTokenRepository | None)
    +verify(raw_token str, device_refresh str | None, now datetime) EmailChangeVerified
  }
  class EmailChangeVerified {
    <<value object>>
    +this_device_signed_out bool
  }
  class EmailChangePolicy {
    <<value object>>
    +link_ttl timedelta
    +resend_cooldown timedelta
    +expires_at(now datetime) datetime
    +resend_wait_seconds(last_sent_at datetime, now datetime) int
  }
  class EmailChangeMailComposer {
    <<service email_change_mail.py>>
    +__init__(public_base_url str)
    +link_for(raw_token str) str
    +verification(to str, name str, link str) MailMessage
  }
  class EmailChangeLimitService {
    <<service email_change_limit.py>>
    +__init__(store WindowCounterStore, key bytes, *, limit int = 5, window_seconds int = 3600)
    +admit(user_id UUID) None
  }
  class WindowCounterStore {
    <<protocol>>
    +hit(key str, limit int, window_seconds int) bool
  }
  class ReauthLimitService {
    <<service 沿用>>
    +verify_current_password(principal Principal, hashed_password str, supplied str | None) None
  }
  class PasswordChangeService {
    <<service 修改>>
    +__init__(db AsyncSession, *, sessions SessionService, reauth ReauthLimitService, hasher PasswordHasher | None, users UserRepository | None, tokens PasswordTokenRepository | None, email_changes EmailChangeRequestRepository | None)
    +change(principal Principal, current_password str | None, new_password str, now datetime) None
  }
  class PasswordLinkService {
    <<service 修改>>
    +redeem(raw_token str, password str, now datetime) PasswordLinkRedemptionData
  }
  class GoogleLinkService {
    <<service 修改>>
    +complete(principal Principal, code str, state str, flow_cookie str | None, now datetime) None
  }
  class GoogleLoginService {
    <<service 修改>>
    +complete(code str, state str, flow_cookie str | None, source SourceInfo, now datetime) IssuedSession
  }
  class SessionService {
    <<service 沿用>>
    +revoke_all(user_id UUID, now datetime) int
  }
  class AccountRetentionService {
    <<service 同步 修改>>
    +purge_email_change_requests() RetentionOutcome
  }
  class EmailChangeRequestRepository {
    <<repository email_changes.py>>
    +get_for_user(user_id UUID) AccountEmailChangeRequest | None
    +get_by_token_hash(token_hash str) AccountEmailChangeRequest | None
    +replace(row AccountEmailChangeRequest) None
    +rotate_if_cooled(user_id UUID, read_hash str, new_hash str, expires_at datetime, sent_at datetime, sent_before datetime) bool
    +restore(user_id UUID, current_hash str, previous EmailChangeSnapshot | None) None
    +take_if_usable(user_id UUID, token_hash str, now datetime) bool
    +delete_for_user(user_id UUID) int
  }
  class EmailChangeSnapshot {
    <<value object>>
    +pending_email str
    +token_hash str
    +expires_at datetime
    +last_sent_at datetime
  }
  class UserRepository {
    <<repository 修改>>
    +get_by_id(user_id UUID) User | None
    +get_by_email(normalized str) User | None
    +change_email_if_unchanged(user_id UUID, *, credential_version int, current_email str, new_email str) bool
  }
  class PasswordTokenRepository {
    <<repository 沿用>>
    +invalidate_open_for_user(user_id UUID, now datetime) int
  }
  class RefreshTokenRepository {
    <<repository 沿用>>
    +get_with_session(token_hash str) tuple | None
  }
  class RedisLoginFailureStore {
    <<repository 修改>>
    +attempt(key str, max_attempts int, lock_seconds int, idle_seconds int) bool
    +hit(key str, limit int, window_seconds int) bool
    +clear(key str) None
  }
  class RetentionRepository {
    <<repository 同步 修改>>
    +delete_email_change_requests(before datetime, limit int) int
  }
  class MailService {
    <<entry app/mail 沿用>>
    +enqueue(message MailMessage) MailDispatch
  }
  class AccountEmailChangeRequest {
    <<model>>
    +user_id UUID
    +pending_email str
    +token_hash str
    +expires_at datetime
    +last_sent_at datetime
  }
  class EmailChangeRequest {
    <<schema request>>
    +new_email NormalizedEmail
    +current_password CurrentPassword | None
  }
  class PendingEmailChangeData {
    <<schema response>>
    +email str
    +resend_available_in_seconds int
  }
  class ProfileData {
    <<schema response 修改>>
    +pending_email_change PendingEmailChangeData | None
    +email_change_available bool
  }
  ProfileRouter --> ProfileService : Depends
  ProfileRouter --> EmailChangeService : Depends
  AccountRouter --> EmailChangeVerificationService : Depends
  ProfileService --> EmailChangeRequestRepository
  ProfileService --> EmailChangePolicy
  ProfileService --> UserRepository
  EmailChangeService --> EmailChangePolicy
  EmailChangeService --> ReauthLimitService
  EmailChangeService --> EmailChangeLimitService
  EmailChangeService --> EmailChangeRequestRepository
  EmailChangeService --> UserRepository
  EmailChangeService --> EmailChangeMailComposer
  EmailChangeService --> MailService
  EmailChangeService ..> EmailChangeSnapshot
  EmailChangeLimitService --> WindowCounterStore
  RedisLoginFailureStore ..|> WindowCounterStore
  EmailChangeVerificationService --> EmailChangeRequestRepository
  EmailChangeVerificationService --> UserRepository
  EmailChangeVerificationService --> PasswordTokenRepository
  EmailChangeVerificationService --> RefreshTokenRepository
  EmailChangeVerificationService --> SessionService
  EmailChangeVerificationService ..> EmailChangeVerified
  PasswordChangeService --> EmailChangeRequestRepository : delete_for_user
  PasswordLinkService --> EmailChangeRequestRepository : delete_for_user
  GoogleLinkService --> EmailChangeRequestRepository : delete_for_user
  GoogleLoginService --> EmailChangeRequestRepository : delete_for_user
  AccountRetentionService --> RetentionRepository
  EmailChangeRequestRepository ..> AccountEmailChangeRequest
  RetentionRepository ..> AccountEmailChangeRequest
```

`PasswordLinkService`、`GoogleLinkService`、`GoogleLoginService` 的建構子各多一個可省略的 `email_changes: EmailChangeRequestRepository | None`，省略時自己以 `db` 建，與既有的 repository 注入同一個寫法；測試因此能注入會失敗的替身。

### 待驗證變更的狀態

```mermaid
stateDiagram-v2
  [*] --> 待驗證 : 送出新 Email（replace，commit 後排信）
  待驗證 --> 待驗證 : 重新寄送（冷卻滿 60 秒，換權杖與兩個時間）
  待驗證 --> 待驗證 : 送出另一個新 Email（replace，不看冷卻）
  待驗證 --> [*] : 排信失敗且送出前沒有列（restore 刪除）
  待驗證 --> [*] : 點連結成功（take_if_usable 刪除，Email 換掉）
  待驗證 --> [*] : 取消（改密碼、設密碼、重設、連結 Google、06-01 改 Email 或停用）
  待驗證 --> 已過期 : 現在超過 expires_at
  已過期 --> [*] : 每日清除，或送出新 Email 時被 replace 刪掉
```

已過期的列對任何讀取都等於沒有：`getCurrentProfile` 不帶、重新寄送回 `404`、點連結回 `400`。

### 交易邊界與 session 生命週期

所有端點走 API 的 async session（`get_db`，每個請求一個），由 service commit 或 rollback；repository 不 commit。每日清除在 worker 上以 `worker_session` 的同步 session 執行，兩種 session 不混用。

| 操作                         | 交易外                                                                                                  | 交易內（一次 commit）                                                                                                   | 失敗時                                                                                                                                         |
| :--------------------------- | :------------------------------------------------------------------------------------------------------ | :---------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------- |
| 送出新 Email                 | 有本地密碼時 `verify_current_password`（Redis、worker thread）；`admit`（Redis）；commit 之後 `enqueue` | 讀帳號、判 `users.email` → 讀舊列成快照 → `DELETE` 這個帳號的列、`INSERT` 新列 → commit                                 | 主鍵撞到（PostgreSQL 上兩個同時送出）rollback 後整段重做一次，再撞到丟 `409 ACCOUNT_UPDATE_CONFLICT`；排信失敗時第二筆交易 `restore` 並 commit |
| 重新寄送                     | `admit`（Redis）；commit 之後 `enqueue`                                                                 | 讀這個帳號的列 → 條件式 `UPDATE`（D2）→ commit                                                                          | 受影響列數 0 時 rollback、重讀分類；排信失敗時同上                                                                                             |
| 點連結                       | —                                                                                                       | D5 的步驟 → commit                                                                                                      | 任何例外都 rollback 再往上丟；那一列、Email、一次性連結、登入狀態都不變                                                                        |
| 讀個人資料                   | —                                                                                                       | 只讀 `users` 與這個帳號的 `account_email_change_request`                                                                | —                                                                                                                                              |
| 改密碼、第一次設密碼（修改） | 同既有                                                                                                  | 既有步驟之外多 `DELETE account_email_change_request WHERE user_id`                                                      | 同既有：rollback 後待驗證的變更也還在                                                                                                          |
| 用連結重設或受邀設定（修改） | 同既有                                                                                                  | 同上                                                                                                                    | 同上                                                                                                                                           |
| 完成連結 Google（修改）      | 同既有                                                                                                  | 同上                                                                                                                    | 同上                                                                                                                                           |
| Google 登入自動連結（修改）  | 同既有                                                                                                  | 只有自動連結那一支多這一步；已連結帳號的登入不動它                                                                      | 同上                                                                                                                                           |
| 每日清除                     | —                                                                                                       | 每批 `DELETE ... WHERE user_id IN (SELECT user_id ... WHERE expires_at <= :now ORDER BY user_id LIMIT 500)` 各自 commit | 例外由 `worker_session` rollback 後原樣往上丟；已 commit 的批次留著，隔天繼續                                                                  |

### 權限檢查點

- **對到的 PRD 格**：§權限矩陣「01 帳號（自己的帳號與個人設定）」平台成員、系統管理員都是 `R/E (o)`；Seeder 管理員同系統管理員。送出新 Email 與重新寄送用 `account.profile.edit`，讀待驗證狀態跟著 `getCurrentProfile` 用 `account.profile.view`。**沒有超出 PRD**
- **`(o)` 的落點**：兩個寫入端點只從 `grant.principal.user_id` 取帳號，路徑與 body 沒有帳號識別碼；沒有任何操作能讀或改別人的待驗證變更
- **點連結不需登入**：連結權杖本身是憑證（與點註冊驗證連結、用連結設定密碼同類）；它只改權杖所屬的那個帳號，與這個瀏覽器登入的是誰無關。不經 `require_permission`，CSRF 放行（理由同既有的點驗證連結：沒有登入 cookie 可防的跨站請求，SameSite=Lax 的 cookie 不會隨跨站 `POST` 送出，權杖是攻擊者拿不到的值）
- **順序**：兩個寫入端點依序是 CSRF → `401 AUTH_REQUIRED` → `403 PERMISSION_DENIED` → `409`（沒有寄信服務）→ `422`（body）→ 現有密碼 → 次數 → 業務錯誤。`require_email_change` 掛在路由 `dependencies` 的 `REQUIRE_EDIT` 之後；handler 參數裡的 `REQUIRE_EDIT` 由 FastAPI 的依賴快取重用，不會判兩次
- **欄位遮蔽**：`ProfileData` 新增的兩欄只回給本人；`PendingEmailChangeData` 只有 `email`（本人輸入的新 Email）與 `resendAvailableInSeconds`。**不回** `token_hash`、權杖原文、`expires_at`、帳號識別碼；目前的 Email 仍只回遮蔽後的字串
- **不透露**：點連結的所有失敗是同一個 `400`，不分過期、被蓋掉、已取消、新 Email 被占用、帳號停用或匿名化（Q19、Q30）；驗證信不寫帳號狀態；舊 Email 不收信
- **「已被使用」**：已登入的本人能從 `409` 得知某個 Email 已有帳號，這是規格 01-05 §Email 的識別規則接受的；每小時 5 次的上限也限住這條路（D3）
- **測試集答案隔離**：標記員能到達這三個端點與 `getCurrentProfile`，但它們只讀寫呼叫者自己的帳號資料；`account` 模組不 import 任何任務、資料集或答案的表。無風險
- **任務設定驅動**：不涉及任務類型

### 錯誤

名稱、訊息鍵與 HTTP 狀態由 `api-contract.md` 定案並寫進 `error-codes.mdx`；這裡列出設計上要分得出來的情況與前端的對照。

| 情況                                                     | 建議                                         | 由誰丟                                                 | 前端（ui-design 對照）                                         |
| :------------------------------------------------------- | :------------------------------------------- | :----------------------------------------------------- | :------------------------------------------------------------- |
| 部署沒有寄信服務（繞過畫面、開著頁面時被拿掉、排信回報） | `409 ACCOUNT_EMAIL_CHANGE_UNAVAILABLE`       | `require_email_change`、`EmailChangeService`           | 重讀個人資料，「變更」不可點並顯示 Q21 那一行（`S27`、`S111`） |
| 現有密碼錯誤或缺少                                       | 沿用 `400 ACCOUNT_CURRENT_PASSWORD_INVALID`  | `ReauthLimitService`                                   | 現有密碼欄下方「現有密碼錯誤」（`S114`）                       |
| 這段登入狀態的現有密碼嘗試已滿                           | 沿用 `429 ACCOUNT_REAUTH_LIMITED`            | `ReauthLimitService`                                   | 「嘗試次數過多，請 30 分鐘後再試」（`S115`）                   |
| 這個帳號這一小時已滿 5 次                                | `429 ACCOUNT_EMAIL_CHANGE_LIMITED`           | `EmailChangeLimitService`                              | 「變更電子郵件的次數過多，請 1 小時後再試」（`S120`～`S122`）  |
| 新 Email 等於目前的或已有帳號在用                        | `409 ACCOUNT_EMAIL_IN_USE`                   | `EmailChangeService.submit`                            | 新 Email 欄下方 Q41 的字面（`S20`、`S84`、`S105`、`S106`）     |
| 重新寄送還在冷卻                                         | `429 ACCOUNT_EMAIL_CHANGE_COOLDOWN`          | `EmailChangeService.resend`                            | 重讀個人資料取剩餘秒數，按鈕倒數（`S25`）                      |
| 重新寄送時沒有還沒過期的待驗證變更                       | `404 ACCOUNT_EMAIL_CHANGE_NOT_FOUND`         | `EmailChangeService.resend`                            | 重讀個人資料，提示消失                                         |
| 驗證信排不進佇列                                         | `503 ACCOUNT_EMAIL_CHANGE_QUEUE_UNAVAILABLE` | `EmailChangeService`                                   | Q9 那句可重試的說明，新 Email 欄保留（`S29`）                  |
| 同時寫入衝突（送出撞主鍵兩次、點連結時帳號已被改）       | 沿用 `409 ACCOUNT_UPDATE_CONFLICT`           | `EmailChangeService`、`EmailChangeVerificationService` | 「平台暫時沒有回應，請稍後再試。」；落地頁加「重試」           |
| 點連結的任何失效                                         | 沿用 `400 ACCOUNT_LINK_UNUSABLE`             | `EmailChangeVerificationService`                       | 失效面板，按鈕依登入與否（`S33`～`S36`、`S73`、`S78`～`S80`）  |
| 欄位不合（新 Email 形狀、超長、未知欄位）                | 沿用 `422`                                   | request schema                                         | 欄位旁的說明                                                   |

### 驗證信

字面由平台組成（規格 Q36），以下是建議，`planner` 寫進 spec delta、`backend-developer` 照寫；與註冊驗證信同一個結構。

- 主旨：`確認你的 Label Suite 新 Email / Confirm your new Label Suite email`
- 純文字（HTML 版同內容，連結是一顆「確認新 Email」／`Confirm new email` 加可複製的網址）：

```text
{name}，你好：

你要求把 Label Suite 帳號的登入 Email 改成這個地址。請開啟下面的連結完成變更；完成之前，登入用的仍是原本的 Email，完成之後所有裝置都要用新 Email 重新登入。

{link}

如果你沒有提出這個要求，請忽略這封信，帳號的 Email 不會變更。

----

Hi {name},

You asked to change the sign-in email of your Label Suite account to this address. Open the link below to finish; until then you still sign in with your current email, and afterwards every device must sign in again with the new one.

{link}

If you did not ask for this, ignore this email and your account's email will not change.
```

## 關鍵情境

序列圖從 CSRF middleware 之後畫起，止於 Router 回傳回應。

### Scenario: 換 Email 寄出驗證信

涵蓋 `S19`；`alt` 涵蓋 `S27`、`S114`、`S115`、`S120`、`S20`、`S84`、`S133`、`S134`。

```mermaid
sequenceDiagram
  participant C as Client
  participant A as require_permission 與 require_email_change
  participant R as ProfileRouter
  participant S as EmailChangeService
  participant RL as ReauthLimitService
  participant L as EmailChangeLimitService
  participant Q as EmailChangeRequestRepository
  participant U as UserRepository
  participant M as MailService
  participant DB as 資料庫
  C->>A: POST /api/v1/email-changes（newEmail、currentPassword）
  alt 沒有 access cookie 或登入狀態失效
    A-->>C: 401 AUTH_REQUIRED
  else 矩陣沒開 account.profile.edit
    A-->>C: 403 PERMISSION_DENIED
  else 部署沒有寄信服務（S27）
    A-->>C: 409 不開放自行換 Email，什麼都沒寫、沒計數
  end
  A->>R: grant
  Note over R: body 驗證：newEmail 正規化、形狀、254 字；不合回 422
  R->>S: submit(principal, newEmail, currentPassword, now)
  S->>U: get_by_id(user_id)
  opt 帳號有本地密碼
    S->>RL: verify_current_password(principal, hash, currentPassword)
    alt 這段登入狀態已滿 10 次（S115）
      RL-->>R: ReauthLimitedError
      R-->>C: 429 ACCOUNT_REAUTH_LIMITED
    else 密碼錯或缺少（S114）
      RL-->>R: CurrentPasswordInvalidError
      R-->>C: 400 ACCOUNT_CURRENT_PASSWORD_INVALID
    end
  end
  S->>L: admit(user_id)
  alt 這一小時已滿 5 次（S120）
    L-->>R: EmailChangeLimitedError
    R-->>C: 429 ACCOUNT_EMAIL_CHANGE_LIMITED，什麼都沒寫
  end
  S->>U: get_by_email(newEmail)
  alt 等於目前的 Email 或已有帳號在用（S20、S84）
    S-->>R: EmailInUseError
    R-->>C: 409 ACCOUNT_EMAIL_IN_USE，沒有建立請求
  end
  Note over S: 別的帳號待驗證中、還沒完成註冊的 Email 不算（S133、S134）
  S->>Q: get_for_user(user_id) → 快照
  S->>Q: replace(新列：pending_email、token_hash、expires_at = now + 30 分、last_sent_at = now)
  Q->>DB: DELETE 舊列；INSERT 新列
  S->>DB: commit
  S->>M: enqueue(驗證信，只寄到新 Email)
  M-->>S: QUEUED
  R-->>C: 201（Location: /api/v1/current-profile）{ email: 新 Email, resendAvailableInSeconds: 60 }
```

### Scenario: 寄不出驗證信時可以重試

涵蓋 `S29`；`alt` 涵蓋 `S111` 在排信當下才發現沒有寄信服務的那一支。

```mermaid
sequenceDiagram
  participant C as Client
  participant R as ProfileRouter
  participant S as EmailChangeService
  participant Q as EmailChangeRequestRepository
  participant M as MailService
  participant DB as 資料庫
  Note over C,R: 授權、現有密碼、次數、已被使用都已通過（同上一張）
  R->>S: submit(...)
  S->>Q: get_for_user(user_id) → 快照（可能是 None）
  S->>Q: replace(新列)
  S->>DB: commit
  S->>M: enqueue(驗證信)
  alt 佇列收不下（MailQueueUnavailableError）
    S->>Q: restore(user_id, 新權杖雜湊, 快照)
    Q->>DB: 快照是 None：DELETE WHERE user_id AND token_hash = 新雜湊；否則 UPDATE 回四欄
    S->>DB: commit
    S-->>R: EmailChangeQueueUnavailableError
    R-->>C: 503，沒有建立請求，前一封的連結照常可用
  else 回報 NOT_CONFIGURED（寄信服務剛被拿掉，S111）
    S->>Q: restore(user_id, 新權杖雜湊, 快照)
    S->>DB: commit
    S-->>R: EmailChangeUnavailableError
    R-->>C: 409 不開放自行換 Email
  end
```

### Scenario: 冷卻結束後可以重新寄送

涵蓋 `S30`、`S80`、`S81`；`alt` 涵蓋 `S25`、`S121`、`S82`。

```mermaid
sequenceDiagram
  participant C as Client
  participant A as require_permission 與 require_email_change
  participant R as ProfileRouter
  participant S as EmailChangeService
  participant L as EmailChangeLimitService
  participant Q as EmailChangeRequestRepository
  participant M as MailService
  participant DB as 資料庫
  C->>A: POST /api/v1/email-change-resends（{}）
  alt 部署沒有寄信服務（S82）
    A-->>C: 409，不寄信；已寄出的連結照常可用
  end
  A->>R: grant
  R->>S: resend(principal, now)
  S->>Q: get_for_user(user_id)
  alt 沒有列或已過期
    R-->>C: 404 ACCOUNT_EMAIL_CHANGE_NOT_FOUND
  else 距 last_sent_at 不到 60 秒（S25）
    R-->>C: 429 ACCOUNT_EMAIL_CHANGE_COOLDOWN，沒有寄信
  end
  S->>L: admit(user_id)
  alt 這一小時已滿 5 次（S121）
    R-->>C: 429 ACCOUNT_EMAIL_CHANGE_LIMITED，前一封的連結照常可用
  end
  S->>Q: rotate_if_cooled(user_id, 讀到的雜湊, 新雜湊, now + 30 分, now, now − 60 秒)
  Q->>DB: UPDATE ... WHERE user_id AND token_hash = 讀到的 AND expires_at > now AND last_sent_at <= now − 60 秒
  alt 受影響列數 0（同時的另一次重新寄送或送出先寫入）
    S->>DB: rollback；重讀後分類
    R-->>C: 429 冷卻中，或 404
  end
  S->>DB: commit（前一封的雜湊不在了，S80；30 分鐘從這一封起算，S81）
  S->>M: enqueue(驗證信)
  Note over S,M: 排信失敗時 restore 回前一封的四欄，處理同上一張
  R-->>C: 201 { email, resendAvailableInSeconds: 60 }
```

### Scenario: 待驗證的變更顯示在 Email 列下方

涵蓋 `S117`、`S118`；`opt` 涵蓋 `S119`、`S126`。

```mermaid
sequenceDiagram
  participant C as Client
  participant A as require_permission
  participant R as ProfileRouter
  participant S as ProfileService
  participant U as UserRepository
  participant Q as EmailChangeRequestRepository
  C->>A: GET /api/v1/current-profile
  alt 未登入或沒有 account.profile.view
    A-->>C: 401 或 403
  end
  A->>R: grant
  R->>S: get(user_id, now)
  S->>U: get_by_id(user_id)
  S->>Q: get_for_user(user_id)
  alt 有列且 expires_at > now
    S->>S: pending_email_change：email = pending_email，resendAvailableInSeconds = max(0, last_sent_at + 60 秒 − now)
  else 沒有列（被取消或用掉，S126）或已過期（S119）
    S->>S: pendingEmailChange = null
  end
  S->>S: emailChangeAvailable = mail_configured()（由依賴工廠注入）
  R-->>C: 200 ProfileData（Email 遮蔽；新 Email 完整，只給本人）
```

### Scenario: 驗證成功後所有裝置都要重新登入

涵蓋 `S24`、`S23`、`S87`、`S28`、`01-05-S15`；`alt` 涵蓋 `S32`～`S34`、`S78`、`S79`、`S80`、`S135`、`S89` 的使用者那一半。

```mermaid
sequenceDiagram
  participant C as 落地頁（前端）
  participant R as AccountRouter
  participant S as EmailChangeVerificationService
  participant Q as EmailChangeRequestRepository
  participant U as UserRepository
  participant T as PasswordTokenRepository
  participant SS as SessionService
  participant DB as 資料庫
  C->>R: POST /api/v1/email-change-verifications（token；CSRF 放行、不需登入）
  Note over R: body 驗證；不讀 mail_configured()（S28）
  R->>S: verify(token, 這一台的 refresh cookie, now)
  S->>Q: get_by_token_hash(sha256(token))
  S->>Q: take_if_usable(user_id, hash, now)
  Q->>DB: DELETE WHERE user_id AND token_hash AND expires_at > now
  S->>U: get_by_id(user_id)
  S->>U: get_by_email(新 Email)
  alt 查不到或沒刪到（過期、被蓋掉、已取消、S33、S32、S80、S89）／帳號停用或匿名化（S79）／新 Email 是目前的或被占用（S78、S135）
    S->>DB: rollback
    R-->>C: 400 ACCOUNT_LINK_UNUSABLE（一律同一個，S34）
  end
  S->>U: change_email_if_unchanged(user_id, credential_version, 目前的 Email, 新 Email)
  U->>DB: UPDATE users SET email, credential_version + 1 WHERE id AND credential_version AND email
  alt 受影響列數 0
    S->>DB: rollback（那一列回來，連結照常可用）
    R-->>C: 409 ACCOUNT_UPDATE_CONFLICT（落地頁顯示可重試）
  else users.email 唯一限制撞到
    S->>DB: rollback
    R-->>C: 400 ACCOUNT_LINK_UNUSABLE
  end
  S->>T: invalidate_open_for_user(user_id, now)（S87）
  S->>SS: revoke_all(user_id, now)
  SS->>DB: UPDATE account_session SET revoked_at（不寫 logged_out_at）
  S->>DB: commit
  R-->>C: 204（cookie 見下一張）
  Note over C: 其他裝置的下一個請求：登入狀態已撤銷 → 401，前端顯示「驗證失敗，請重新登入」；只有新 Email 能登入（S23）
```

### Scenario: 換 Email 驗證成功後這一台回到登入頁

涵蓋 `S76`；`alt` 涵蓋 `S132`。

```mermaid
sequenceDiagram
  participant C as 落地頁（前端）
  participant R as AccountRouter
  participant S as EmailChangeVerificationService
  participant RT as RefreshTokenRepository
  participant DB as 資料庫
  C->>R: POST /api/v1/email-change-verifications（token，cookie 照常帶）
  R->>R: SessionCookies.read_refresh(request)
  R->>S: verify(token, device_refresh, now)
  Note over S: 換 Email、作廢連結、revoke_all（同上一張）
  S->>RT: get_with_session(sha256(device_refresh))
  RT->>DB: SELECT refresh token、登入狀態、帳號
  S->>DB: commit
  alt 這一台的登入狀態屬於被換 Email 的帳號（S76）
    S-->>R: EmailChangeVerified(this_device_signed_out=True)
    R-->>C: 204，清三個登入 cookie；前端直接回登入頁、不顯示說明
  else 這一台沒有登入，或登入的是另一個帳號（S132）
    S-->>R: EmailChangeVerified(this_device_signed_out=False)
    R-->>C: 204，不碰 cookie；另一個帳號照常登入
  end
```

### Scenario: 改密碼取消待驗證的換 Email

涵蓋 `S123`、`S124`、`S126`；`01-03-S54`（`PasswordLinkService.redeem`）、`S125`（`GoogleLinkService.complete`）與 Google 登入的自動連結是同一個做法，只畫改密碼這一支。

```mermaid
sequenceDiagram
  participant C as Client
  participant R as ProfileRouter
  participant S as PasswordChangeService
  participant U as UserRepository
  participant T as PasswordTokenRepository
  participant Q as EmailChangeRequestRepository
  participant SS as SessionService
  participant DB as 資料庫
  C->>R: PUT /api/v1/current-password
  Note over R,S: 授權、現有密碼與雜湊新密碼同既有
  R->>S: change(principal, currentPassword, newPassword, now)
  S->>U: set_password_if_unchanged(...)
  S->>T: invalidate_open_for_user(user_id, now)
  S->>Q: delete_for_user(user_id)
  Q->>DB: DELETE account_email_change_request WHERE user_id
  S->>SS: revoke_others(user_id, session_id, now)
  alt 任何一步失敗
    S->>DB: rollback（密碼、連結、待驗證的變更、登入狀態都不變）
    R-->>C: 409 或 500
  end
  S->>DB: commit
  R-->>C: 204
  Note over C: 之後點那封驗證信的連結 → 400 ACCOUNT_LINK_UNUSABLE（失效面板）；Email 列不再顯示提示（S126）
```

### Scenario: 系統管理員改 Email 後待驗證的連結失效

涵蓋 `S89` 的使用者那一半。系統管理員改 Email 的操作屬 #728；本次只提供取消的掛點，測試以直接改 `users.email` 並呼叫 `delete_for_user` 代替（技術待決 T8）。

```mermaid
sequenceDiagram
  participant AD as 06-01 的 service（#728，尚未實作）
  participant Q as EmailChangeRequestRepository
  participant C as 落地頁（前端）
  participant R as AccountRouter
  participant S as EmailChangeVerificationService
  participant DB as 資料庫
  AD->>DB: UPDATE users SET email（06-01 的交易）
  AD->>Q: delete_for_user(user_id)（同一筆交易）
  AD->>DB: commit
  C->>R: POST /api/v1/email-change-verifications（舊信的 token）
  R->>S: verify(...)
  S->>Q: get_by_token_hash(...)
  Q-->>S: None
  S->>DB: rollback
  R-->>C: 400 ACCOUNT_LINK_UNUSABLE；Email 是系統管理員改的那一個
```

## 常駐文件異動

規劃階段已改好，內容以常駐文件為準；這裡只摘要。

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`

| 節                            | 異動 | 摘要                                                                                                                                                                                                                                                       |
| :---------------------------- | :--- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| §模組一覽                     | 修改 | `account` 列加三個 operationId                                                                                                                                                                                                                             |
| §預定模組與資料表歸屬         | 修改 | `account` 的 model 8 張（加 `account_email_change_request`）；未實作拿掉換 Email，06-01 寫明改 Email 與停用時要取消待驗證的變更                                                                                                                            |
| §account（開頭四段）          | 修改 | 十三個與九個端點；現有密碼三處共用；新增一段說明換 Email 的送出、重新寄送、還原、點連結的交易與取消的掛點；五支每日清除                                                                                                                                    |
| §account（分層表）            | 修改 | Router、Repository、Tasks、Models、Schemas 五列加入新元件                                                                                                                                                                                                  |
| §account（`service/` 檔案表） | 修改 | 新增 `email_change.py`、`email_change_verification.py`、`email_change_mail.py`、`email_change_limit.py` 四列；`reauth_limit.py`、`retention.py`、`google.py`、`google_link.py`、`password_link.py`、`profile.py`、`password_change.py`、`errors.py` 跟著改 |
| §account（Class 圖）          | 修改 | 加換 Email 的 service、value object、Protocol、repository 與 `RedisLoginFailureStore.hit`、`UserRepository.change_email_if_unchanged`；四條 `delete_for_user` 關聯                                                                                         |
| §account（主要情境）          | 新增 | 「驗證成功後所有裝置都要重新登入」                                                                                                                                                                                                                         |
| §`core/` 各模組               | 修改 | `tokens.py` 六把金鑰；`csrf.py` 放行清單八條                                                                                                                                                                                                               |
| §app factory 與 lifespan      | 修改 | 六把金鑰；同一個 store 實例另放進 `app.state.email_change_limit_store`，測試三個都換                                                                                                                                                                       |
| §每日排程                     | 修改 | 業務的每日工作五支                                                                                                                                                                                                                                         |
| §測試輔助                     | 修改 | `FakeLoginFailureStore` 加 `hit`，共用 fixture 換三個 state                                                                                                                                                                                                |
| §已知限制                     | 修改 | 沒有 Redis 時三種計數都放行                                                                                                                                                                                                                                |
| §決策紀錄                     | 新增 | 一列                                                                                                                                                                                                                                                       |

錯誤碼與端點授權的常駐文件（`error-codes.mdx`、`endpoint-authorization.mdx`）由 `api-contract` 階段改。

## 資料模型異動

- 字典：`docs/diagrams/architecture/data-table-dictionary.mdx`
- ER：`docs/diagrams/architecture/database-schema.er.json`

字典與 ER 已同步，`pnpm check:er` 通過。欄 383 → 380，表數與單欄 FK 不變。

| 表                             | 異動                                                   | 欄位／索引                                                                                                                                                                                                                                                                       | 波及的表（依字典 FK 與被參照）                                                                            | Alembic migration 可逆                                                                                                                                                               | SQLite 與 PostgreSQL 的差異                                                                                                                                                                                                                                                                                   |
| :----------------------------- | :----------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `account_email_change_request` | 新建（字典的候選設計改成以帳號為主鍵、只留目前那一列） | `user_id` `uuid` PK、FK → `users.id` CASCADE；`pending_email` `varchar(254)` NOT NULL；`token_hash` `char(64)` NOT NULL、唯一；`expires_at` timestamptz NOT NULL、索引；`last_sent_at` timestamptz NOT NULL。拿掉候選設計的 `id`、`verified_at`、`created_at` 與部分唯一索引提案 | 指向 `users`（CASCADE）；不被任何表參照。`users` 本身不改，帳號沒有刪除路徑，CASCADE 只在測試清資料時用到 | 可逆：up 建表、兩個索引與 FK；down 只 `DROP TABLE`，不碰 `users`，所以 SQLite 不會重建 `users`（不觸發 #867 T2 的 RESTRICT 問題）。down 會丟掉還沒驗證的變更，只影響使用者要重新送出 | 型別走既有的 `Uuid`、`UtcDateTime`、`CHAR(64)`，兩邊同一套；約束名稱照 `NAMING_CONVENTION`（`pk_`、`fk_`、`uq_`、`ix_`）。FK 的 CASCADE 在 SQLite 靠 `core.db` 每條連線的 `PRAGMA foreign_keys=ON`。沒有部分索引、沒有 JSON。並發：PostgreSQL 上兩個同時送出會在主鍵撞到（重做一次）；SQLite 寫入互斥，不會撞 |

`users` 不加欄：換 Email 改的是既有的 `email`，用既有的唯一限制擋同時換成同一個 Email。`credential_version` 加一沿用既有欄位。

## 部署與設定

- 不新增環境變數：換 Email 次數沿用 `REDIS_URL` 的 database 2（與登入失敗鎖定、現有密碼次數同一個 store 實例）；政策（30 分鐘、60 秒、每小時 5 次）是程式裡的常數，屬業務規則
- `TokenKeys` 多一把衍生金鑰，從同一個 `AUTH_SECRET` 衍生，不必另設祕密
- 新增一支每日工作 `purge_email_change_requests`，在 `app/worker.py` 的 `TASK_MODULES`（既有）與 `DAILY_JOBS` 登記；時間上限用預設 270／300 秒
- 前端路由 `/account/verify-email-change` 由 ui-design 新增；驗證信的連結路徑寫成 `email_change_mail.py` 的常數，兩邊要一致

## system-analysis 待決問題的處理

| #     | 處理                                                                                                                     |
| :---- | :----------------------------------------------------------------------------------------------------------------------- |
| 1     | 取消做成 `delete_for_user`（D9）；`S89` 以直接改 `users.email` 加呼叫取消驗使用者那一半，端到端標部分驗證移交 #728（T8） |
| 2     | `S79` 以測試直接把帳號設成停用、寫 `anonymized_at` 後點連結驗證；匿名化時刪這一列由做匿名化的 change 處理（字典已寫）    |
| 3     | 已定（Q46）：D11                                                                                                         |
| 4     | 已定（Q49）：D5、D6，失敗都 rollback、連結照常可用                                                                       |
| 5     | 已定（Q50）：D7                                                                                                          |
| 6     | 已定（Q47）：D10；計數範圍見 T1                                                                                          |
| 7     | 已定（Q48、`01-03-S54`）：D9；Google 登入的自動連結見 T3                                                                 |
| 8     | 已定（Q45）：D3                                                                                                          |
| 9     | 已定（Q51）：只比對 `users.email`                                                                                        |
| 10–13 | 規格文字、PRD、異動紀錄與 Issue 本文，不影響後端設計                                                                     |

## 測試

後端測試在 SQLite 與 PostgreSQL 兩個回合都跑。整合測試不替換 `app` 物件、不寫 `dependency_overrides`、不用 mock（`.semgrep/test-boundaries.yml`）：Redis 用 `tests/support/lockout.py` 的 `FakeLoginFailureStore`（共用 fixture 放進 `app.state` 的三個位置，那是組裝點的 state，不是替換 app 物件）；寄信用既有的 `PublishSpy` 在 kombu 邊界攔截，或建構沒有寄信設定的 app；要讓內部步驟失敗時，直接建構 service 並從建構子注入測試替身類別。這台機器的 `localhost:6379` 有正式用的 Redis，**任何測試都不得連它**：真 Redis 只在 `redis` 標記的測試以 `TEST_REDIS_URL` 連，沒設就跳過。

| 層          | 檔案（建議）                                                              | 驗什麼                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| :---------- | :------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| unit        | `tests/unit/test_email_change_limit_service.py`                           | 直接建構 `EmailChangeLimitService` 加 `FakeLoginFailureStore`：同一帳號 5 次放行、第 6 次 `429`；假時鐘過 3600 秒後重新計；兩個帳號各自計；鍵以 `email-change-limit:v1:` 開頭、64 字元十六進位、不含帳號識別碼原文、與同一把 secret 下的另兩種鍵不同；store 丟 `LoginFailureStoreUnavailable` 時放行並寫一行不含鍵的 `WARNING`                                                                                                                                                                           |
| unit        | `tests/unit/test_email_change_mail.py`                                    | 只寄到 `to`；主旨、純文字、HTML 都中英雙語且繁中在前；連結只出現一條（每個版本各一次）、在 fragment；姓名經 `html.escape`；不含有效期、帳號狀態；`kind` 是 `email_change`                                                                                                                                                                                                                                                                                                                                |
| unit        | `tests/unit/test_email_change_policy.py`                                  | `expires_at`、`resend_wait_seconds` 的邊界（剛好 60 秒為 0、59.x 秒向上取整）                                                                                                                                                                                                                                                                                                                                                                                                                            |
| unit        | `tests/unit/test_normalized_email_field.py`（或擴充既有註冊 schema 測試） | 抽出後 `RegistrationRequest` 的錯誤代碼與欄位不變                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| unit        | `tests/unit/test_tokens.py`（既有，擴充）                                 | 六把金鑰互不相同、`repr` 不含金鑰                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| integration | `tests/integration/test_email_change.py`                                  | 送出：`201` 帶 `Location`、回完整新 Email 與 60；資料庫只有一列、存雜湊；`PublishSpy` 收到一封寄到新 Email；有本地密碼時錯密碼 `400`、省略 `400`、沒有本地密碼時省略可成功且不計數；與現有密碼錯誤合計（改密碼 6 次加換 Email 4 次）後 `429`；等於目前（大小寫不同）`409`、已有帳號 `409`（兩者都沒寫列、沒寄信、但有計數）；別的帳號待驗證中或註冊未完成的 Email 照常 `202`；送第二個新 Email 舊雜湊不在、不看冷卻；第 6 次 `429` 不寫不寄；未登入 `401`、沒 CSRF `403`、矩陣關掉 `403`；未知欄位 `422` |
| integration | `tests/integration/test_email_change_resend.py`                           | 冷卻內 `429`、不寄；假時鐘過 60 秒後 `201`、舊權杖不能用、新權杖在第 25＋20 分鐘仍可用；沒有列或過期 `404`；第 6 次 `429` 且前一封仍可用                                                                                                                                                                                                                                                                                                                                                                 |
| integration | `tests/integration/test_email_change_unavailable.py`                      | 沒有寄信設定的 app：送出與重新寄送 `409`、沒寫列、沒計數、`401` 仍先於 `409`；有列時點連結照常成功（`S28`）；`getCurrentProfile` 的 `emailChangeAvailable` 為假                                                                                                                                                                                                                                                                                                                                          |
| integration | `tests/integration/test_email_change_mail_failure.py`                     | 直接建構 `EmailChangeService`，注入佇列收不下與回報 `NOT_CONFIGURED` 的 `MailService` 替身類別：送出前沒有列 → 失敗後沒有列；有舊列 → 失敗後舊列四欄原樣、舊權杖可用；分別回 `503` 與 `409`                                                                                                                                                                                                                                                                                                              |
| integration | `tests/integration/test_email_change_verification.py`                     | 兩台登入：點連結 `204`、`users.email` 是新的、`credential_version` 加一、兩台下一個請求 `401`、新 Email 能登入舊的不能；這一台 cookie 屬於該帳號時回應清三個 cookie，另一個帳號登入的瀏覽器不清且仍可用；先前申請的重設連結 `ACCOUNT_LINK_UNUSABLE`；失敗：未知權杖、過期、被蓋掉、取消後、帳號停用、`anonymized_at` 有值、新 Email 已被別的帳號占用、兩個帳號換同一個 Email 後點的——都 `400`、什麼都沒改；同一權杖第二次 `400`                                                                          |
| integration | `tests/integration/test_email_change_atomicity.py`                        | 直接建構 `EmailChangeVerificationService`，注入 `revoke_all` 丟例外的 `SessionService` 子類別：例外往上丟、Email 沒換、那一列還在、一次性連結沒作廢、登入狀態都在，之後用同一個權杖成功；並發：讀到帳號之後另一個連線改了 `credential_version`，回 `409` 且那一列還在                                                                                                                                                                                                                                    |
| integration | `tests/integration/test_email_change_cancellation.py`                     | 有待驗證變更時，改密碼、第一次設密碼、用重設連結設定、完成連結 Google（`FakeGoogle`）、Google 登入自動連結各自成功後：列不在、`getCurrentProfile` 不帶、點連結 `400`；各自失敗（注入失敗的協作者）時列還在                                                                                                                                                                                                                                                                                               |
| integration | `tests/integration/test_profile.py`（既有，擴充）                         | 回應鍵的集合恰好是 allowlist 加兩欄；有列時 `pendingEmailChange` 正確、過期後 `null`；剩餘秒數隨假時鐘遞減；不含 `token_hash`                                                                                                                                                                                                                                                                                                                                                                            |
| integration | `tests/integration/test_account_retention.py`（既有，擴充）               | `purge_email_change_requests` 只刪過期的列、分批、未過期的不動                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| integration | `tests/integration/test_login_failure_store_redis.py`（既有，擴充）       | `redis` 標記，只在 backend-redis job 對 `TEST_REDIS_URL` 跑：`hit` 第一次設 3600 秒 TTL、之後不延長、到上限回假且不計、與 `attempt` 的鍵互不影響。**不得**連 `localhost:6379`                                                                                                                                                                                                                                                                                                                            |
| integration | `tests/integration/test_migrations.py`（既有，擴充）                      | 新 revision 在兩種資料庫 up → down → up；down 在已有 `users` 與其他帳號表的列時成功、那些列還在                                                                                                                                                                                                                                                                                                                                                                                                          |
| unit        | `tests/unit/test_test_apps_use_the_fake_lockout_store.py`（既有，擴充）   | 每個自建 app 又登入的測試檔與兩個共用 fixture 都換了 `email_change_limit_store`                                                                                                                                                                                                                                                                                                                                                                                                                          |
| unit        | 既有的 import 與 OpenAPI 檢查                                             | `uv run lint-imports` 通過；operationId 唯一、匯出的 `openapi.json` 與前端產生的 client 同步；CSRF 放行清單的單元測試加一條                                                                                                                                                                                                                                                                                                                                                                              |

## 技術待決問題

| #   | 問題                                                                                                                                   | 建議                                                                                                                                                                                                                                                   | 影響                                                       |
| :-- | :------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------- |
| T1  | 每小時 5 次算哪些送出？規格 Q47 只寫「送出新 Email 加重新寄送」，沒說被擋成「已被使用」的那一次、或排信失敗的那一次算不算              | 現有密碼與部署檢查都通過之後的每一次都算，含「已被使用」與排信失敗；冷卻被擋、`404`、沒有寄信服務、現有密碼錯不算。理由：「已被使用」是唯一能逐一探查 Email 有沒有帳號的路，不算就沒有上限；排信失敗是故障，Redis 計數沒有退還的原子操作，接受多算一次 | `EmailChangeService` 的呼叫順序；specs 的 Scenario         |
| T2  | 「每小時 5 次」用固定時間窗（第一次起算一小時）還是沿用登入鎖定的 Lua（每次計入都把 TTL 重設成一小時，等於「最後一次之後一小時」）     | 固定時間窗，加第二支 Lua `hit`。沿用 `attempt` 會讓每 50 分鐘送一次的人在第 5 次時被擋一小時，比規格嚴；新 Lua 只有 6 行，store、錯誤與假 store 都沿用                                                                                                 | `RedisLoginFailureStore`、假 store                         |
| T3  | Google **登入**時的自動連結（Email 相同的既有帳號第一次用 Google 登入）也算 Q48 的「連結 Google 帳號成功」嗎                           | 算，同樣取消：它同樣寫入 `google_subject`、清掉本地密碼、撤銷全部登入狀態，是同一種認證方式的改變；不取消的話，被盜的登入狀態送出的換 Email 會在使用者「改用 Google 登入」之後仍然有效                                                                 | `GoogleLoginService`；specs 是否要多一個 Scenario（01-01） |
| T4  | 排信失敗時要還原前一列，還是像自行註冊那樣只刪掉新列、前一條連結就此作廢                                                               | 還原。換 Email 有重新寄送，若只刪新列，重新寄送失敗會讓待驗證提示消失、前一封的連結也不能用；還原只要多記一份快照與一個條件式寫入                                                                                                                      | `EmailChangeRequestRepository.restore`                     |
| T5  | 「這個部署能不能自行換 Email」放 `ProfileData.emailChangeAvailable`，還是沿用 #867 接縫建議的 `getAuthOptions.selfRegistrationEnabled` | 放 `ProfileData`：被 `409` 拒絕後前端重讀個人資料就拿到新狀態；自行註冊之後可能有自己的開關，兩者不該綁在一起。值同樣來自 `mail_configured()`                                                                                                          | `api-contract.md`、ui-design 的資料需求                    |
| T6  | 三個端點的路徑、狀態碼與錯誤碼名稱                                                                                                     | api-contract 定案為 `POST /email-changes`（`201`）、`POST /email-change-resends`（`201`）、`POST /email-change-verifications`（`204`）與上方「錯誤」表的碼；由 `api-contract.md` 依 A1 定案，有改名時同步改 `backend-modules.mdx`                      | `api-contract.md`、`backend-modules.mdx`                   |
| T7  | 驗證信的落地頁路徑                                                                                                                     | `/account/verify-email-change`（ui-design 的提議）；後端常數與前端路由同一個字串，連結值放 fragment                                                                                                                                                    | `email_change_mail.py`、`frontend-routes.mdx`              |
| T8  | `S89` 的前提「系統管理員改 Email」屬 #728，尚未實作                                                                                    | 本次驗使用者那一半：測試直接改 `users.email` 並在同一筆交易呼叫 `delete_for_user`，之後點連結 `400`；`acceptance.md` 標部分驗證移交 #728，ops 在 #728 本文加一條「改 Email 與停用時在同一筆交易呼叫 `EmailChangeRequestRepository.delete_for_user`」   | `acceptance.md`、#728 本文                                 |
| T9  | 匿名化（ADR-008 D7）還沒有實作，它要刪這張表的列                                                                                       | 字典已寫「帳號匿名化時一併刪除」；做匿名化的 change 照做，本單不實作。在那之前匿名化不會發生，點連結時的 `anonymized_at` 檢查已涵蓋                                                                                                                    | 之後的資料保留與匿名化 change                              |
| T10 | 換 Email 之後，舊 Email 的登入失敗計數鍵與任務邀請（03-03）怎麼對應                                                                    | 不處理：登入失敗鍵 30 天自然過期，不影響新 Email；任務邀請屬 03-03，尚未實作                                                                                                                                                                           | 無                                                         |

## 給 `planner` 的提示

- spec delta：換 Email 放進 #867 建立的個人設定 capability（`account-profile`）；撤銷全部登入狀態的事件多一種，修改 `login-session`；一次性連結作廢的觸發多「Email 換過」與四種改動取消待驗證的變更，修改 `password-reset` 與 `account-password-change`；驗證信修改 `mail-delivery`；保留規則修改 `account-retention`。T3 若採用，`account-login` 也要改
- `tasks.md` 的分組建議：`NormalizedEmail` 抽出（行為不變，先做）→ migration 與 model（`dba`）→ `TokenKeys` 第六把與 store 的 `hit`、假 store、state 接線與守門測試 → `EmailChangeLimitService` → repository → `EmailChangeService` 與信 → `EmailChangeVerificationService` 與 CSRF 放行 → `ProfileService` 兩欄 → 四個既有交易的取消 → 每日清除 → 前端 → 常駐文件依實作校正
