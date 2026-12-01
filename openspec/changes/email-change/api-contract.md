# API Contract

本份是 change `email-change`（Issue #868，規格 01-04 §換 Email，加上從 #726 移交的 `01-05-S15`、從 #724 移交的「換 Email 作廢一次性連結」與規格 01-03 的 `01-03-S54`）的前後端交接依據。內容包括：三個新端點、一個多了欄位的既有回應、四個改了行為的既有端點，各自的路徑、operationId、request 與 response 欄位、錯誤碼、角色、欄位遮蔽與測試集答案隔離。分層、交易與序列見 `system-design.md`，本份不重畫。

全部端點掛在 `/api/v1`，成功回應包一層 envelope `{ success, code, message, data, timestamp, traceId }`，下面各段的 Response 只寫 `data` 那一層。本次只有一個 envelope 例外：`createEmailChangeVerification` 回 `204` 無 body，理由寫在該段。

本份定案 `system-design.md` 的技術待決 T6（路徑、狀態碼與錯誤碼名稱）與 T7（落地頁路徑），並照維護者授權採用的 T1–T5、T8 寫成契約。與 `system-design.md` 有一處不同，以本份為準：送出新 Email 與重新寄送的成功狀態從設計暫用的 `202` 定為 **`201` 帶 `Location`**。理由見 [§共用約定](#共用約定)；`system-design.md` 與 `backend-modules.mdx` 已跟著改。

## 端點總覽

| Method  | Path                                 | operationId                     | 模組（tag） | 角色                                                     | 異動                                                                                                                                                 |
| :------ | :----------------------------------- | :------------------------------ | :---------- | :------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST`  | `/api/v1/email-changes`              | `createEmailChange`             | `account`   | 平台成員、系統管理員（含 Seeder 管理員），只限自己的帳號 | 新增                                                                                                                                                 |
| `POST`  | `/api/v1/email-change-resends`       | `createEmailChangeResend`       | `account`   | 同上                                                     | 新增                                                                                                                                                 |
| `POST`  | `/api/v1/email-change-verifications` | `createEmailChangeVerification` | `account`   | 不檢查；持有驗證連結權杖的人，已登入與未登入都可以       | 新增                                                                                                                                                 |
| `GET`   | `/api/v1/current-profile`            | `getCurrentProfile`             | `account`   | 平台成員、系統管理員（含 Seeder 管理員），只限自己的帳號 | 修改：`data` 多 `pendingEmailChange`、`emailChangeAvailable` 兩欄（新增欄位，不是 BREAKING）                                                         |
| `PATCH` | `/api/v1/current-profile`            | `updateCurrentProfile`          | `account`   | 同上                                                     | 修改：回應同 `getCurrentProfile`，多兩欄                                                                                                             |
| `PUT`   | `/api/v1/current-password`           | `updateCurrentPassword`         | `account`   | 同上                                                     | 修改行為：成功時也取消待驗證的 Email 變更；request、response 不變                                                                                    |
| `POST`  | `/api/v1/password-link-redemptions`  | `createPasswordLinkRedemption`  | `account`   | 不檢查（既有）                                           | 修改行為：成功時也取消所屬帳號待驗證的 Email 變更；request、response 不變                                                                            |
| `POST`  | `/api/v1/google-links`               | `createGoogleLink`              | `account`   | 平台成員、系統管理員（含 Seeder 管理員），只限自己的帳號 | 修改行為：成功時也取消待驗證的 Email 變更；request、response 不變                                                                                    |
| `POST`  | `/api/v1/google-sessions`            | `createGoogleSession`           | `account`   | 不檢查（既有）                                           | 修改行為：**自動連結**那一支成功時也取消那個帳號待驗證的 Email 變更；request、response 不變（01-01 的移交，見 [§給 01-01 的移交](#給-01-01-的移交)） |

operationId 由 `app/core/openapi.py` 的 `generate_operation_id` 從 method 與最後一段資源算出：`POST /email-changes` → `createEmailChange`、`POST /email-change-resends` → `createEmailChangeResend`、`POST /email-change-verifications` → `createEmailChangeVerification`。三個名字與既有的二十個 operationId 都不撞，不需要加父資源。三條路徑是命令資源，名詞化的「一次換 Email 的申請」「一次重新寄送」「一次驗證」，沿用 `/registrations`、`/registration-verifications` 的寫法，不是動詞式路徑。

### 共用約定

**權限與帳號來源**：`createEmailChange` 與 `createEmailChangeResend` 掛 `require_permission(account.profile.edit)`（`router/profile.py` 的 `REQUIRE_EDIT`）。帳號一律取自 `grant.principal.user_id`，現有密碼次數另用 `grant.principal.session_id`；**路徑、query 與 body 都沒有帳號識別碼**（`(o)`）。`createEmailChangeVerification` 不掛任何授權依賴：連結權杖本身就是憑證，它只改權杖所屬的帳號，與這個瀏覽器登入的是誰無關。

**部署沒有寄信服務**：兩個寫入端點以路由的 `dependencies` 依序掛 `REQUIRE_EDIT`、`require_email_change`。`require_email_change` 在 `Settings.mail_configured()` 為假時丟 `409 ACCOUNT_EMAIL_CHANGE_UNAVAILABLE`，先於 body 驗證，所以 body 是可解析的 JSON 時先回 `409`，JSON 解析失敗仍是 `422`（與 `createRegistration` 相同）。`401`／`403` 仍在它之前。`createEmailChangeVerification` 不看寄信設定（規格 01-04 Q22、`S28`）。

**拒絕順序**（兩個寫入端點）：`403 CSRF_FAILED`（middleware，路由之前）→ `401 AUTH_REQUIRED` → `403 PERMISSION_DENIED` → `409 ACCOUNT_EMAIL_CHANGE_UNAVAILABLE` → `422 VALIDATION_FAILED` → 各端點的業務錯誤（順序寫在各段）。

**CSRF**：`createEmailChange`、`createEmailChangeResend` 照預設驗 `X-CSRF-Token`。`createEmailChangeVerification` 加進 `CSRF_EXEMPT_OPERATIONS`（共八條），理由同既有的點註冊驗證連結：送出它的是不一定登入的落地頁，跨站請求帶不到連結權杖，SameSite=Lax 的 cookie 也不會隨跨站 `POST` 送出。

**成功狀態**：送出新 Email 與重新寄送都產生一條新的驗證連結，回應確認了建立的結果（新 Email 與冷卻秒數），所以依 A1 回 `201`。待驗證的變更沒有自己的讀取端點，它只透過個人資料讀回，因此 `Location` 指向 `/api/v1/current-profile`，同 `createRegistrationVerification` 的 `Location` 指向 `/api/v1/current-session` 的做法。不用 `202`：A1 的 `202` 限於「回應不得確認建立了什麼」，自行註冊要防帳號探測才用它；這裡使用者已登入、本來就要看到結果。

**只收 JSON、未知欄位**：body 一律 `Content-Type: application/json`，繼承 `RequestModel`：只收 camelCase、未宣告的欄位回 `422`（`errors[].code` 為 `extra_forbidden`）。三個端點都沒有 query 參數，送了會被忽略。

**語系**：錯誤外層的 `message` 依 `Accept-Language`；本份引用的中文句子是 zh-TW 的值。前端依 `status` 與 `code` 對到自己語言檔的鍵，不顯示也不翻譯後端的 `message`。各段的「前端對應」寫出鍵名，字面以 `ui-design.md` §語言檔鍵 為準。

**沒有回應**：`5xx`、逾時與網路錯誤，個人設定頁一律顯示「平台暫時沒有回應，請稍後再試。」（規格 01-04 Q9），各段不另寫。

**換 Email 的次數**：`createEmailChange` 與 `createEmailChangeResend` 共用一個計數，範圍是**這個帳號**（不是登入狀態）。規則如下：

- 固定時間窗：從這一小時的第一次起算 3600 秒，合計最多 5 次，第 6 次起回 `429 ACCOUNT_EMAIL_CHANGE_LIMITED`。被擋時什麼都不寫、不寄，已寄出的連結照常可用；不帶 `Retry-After`，body 不帶次數或剩餘時間。
- **算進去的**：通過部署檢查與現有密碼檢查之後的每一次送出或重新寄送，包括回 `409 ACCOUNT_EMAIL_IN_USE` 的、排信失敗回 `503`／`409` 的。
- **不算的**：現有密碼錯或被擋（那些計入下一條的 10 次）、沒有寄信服務、重新寄送的冷卻 `429`（含輸掉同時的另一次重新寄送或送出，條件式寫入沒搶到）、重新寄送的 `404`、欄位 `422`。重新寄送在條件式寫入成功之後才計數，已滿時撤回寫入，前一封的連結照常可用。
- 計數服務連不上時放行，不回這個碼。

**現有密碼的嘗試次數**：`createEmailChange` 加入 #867 的共用計數。範圍是**這一段登入狀態**，與 `updateCurrentPassword`、`createGoogleLinkAuthorization` 三處合計輸錯 10 次後，30 分鐘內三支都回 `429 ACCOUNT_REAUTH_LIMITED`（規格 01-04 Q45、`S115`）。行為與 #867 的契約相同：連正確的密碼也擋、輸對一次歸零、不鎖帳號。沒有本地密碼的帳號不問現有密碼、不計數（`S116`）。

**同時寫入衝突**：兩個同時的送出撞到主鍵兩次，或點連結時帳號在讀到之後被別的請求改掉，rollback 後回 `409 ACCOUNT_UPDATE_CONFLICT`，什麼都不寫，連結照常可用。

**通用錯誤**：每個端點另外可能回父 router 宣告的 `404`、`405`、`406`、`500`，下面各段不重列。`401 AUTH_REQUIRED` 由 A6 那一層先試一次延續，延續失敗才清前端登入狀態並帶到登入頁，各段不重寫。

**測試集答案隔離**：標記員能到達這三個端點與 `getCurrentProfile`（標記員是平台成員）。它們只讀寫呼叫者自己（或連結權杖所屬帳號）的 `users.email`、登入狀態、一次性連結與待驗證的 Email 變更；`account` 模組不 import 任何任務、資料集或答案的表。各段的「測試集答案隔離」都是「無」，理由同此。

### 與 ui-design 的對齊

`ui-design.md` §資料來源 寫的是預期的資料需求，沒有定欄位名；本份定的名稱為準。逐項對照：

| ui-design 的需求                                                             | 本份的契約                                                                                                                                                                                                             | 以誰為準                                               |
| :--------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------- |
| `getCurrentProfile` 帶待驗證的變更：有沒有、新 Email、冷卻剩餘秒數；過期不帶 | `pendingEmailChange: { email, resendAvailableInSeconds } \| null`                                                                                                                                                      | 本份（命名）                                           |
| 這個部署能不能自行換 Email                                                   | `emailChangeAvailable: boolean`，放 `getCurrentProfile`（ui-design 的「待對齊」以此定案）                                                                                                                              | 本份                                                   |
| 新 Email 完整顯示                                                            | `pendingEmailChange.email` 與送出、重新寄送回應的 `email` 都是完整、正規化後的值                                                                                                                                       | 一致                                                   |
| 送出新 Email 回應帶待驗證資訊與冷卻剩餘秒數                                  | `createEmailChange` 的 `data` 是 `PendingEmailChangeData`                                                                                                                                                              | 一致                                                   |
| 重新寄送：回應帶新的冷卻秒數；**冷卻未到時回剩餘秒數**                       | 成功時同上。冷卻未到回 `429 ACCOUNT_EMAIL_CHANGE_COOLDOWN`，**錯誤外層不帶剩餘秒數**（錯誤的 `data` 一律 `null`，A7）；前端收到後重讀 `getCurrentProfile`，從 `pendingEmailChange.resendAvailableInSeconds` 取剩餘秒數 | 本份；ui-design 的 `useEmailChange` 錯誤對照要寫這一步 |
| 沒有寄信服務時仍顯示待驗證提示、不給重新寄送                                 | `emailChangeAvailable` 為 `false` 時 `pendingEmailChange` 照常回（列還在、連結照常可用）；重新寄送回 `409`                                                                                                             | 一致                                                   |
| 落地頁：比照 `createRegistrationVerification`，body 只有連結值               | `createEmailChangeVerification`，body 只有 `token`；成功 `204`                                                                                                                                                         | 一致                                                   |
| 落地頁成功後重查登入狀態、前往登入頁；另一個帳號登入時由守門帶到落點         | 這一台的登入屬於被換 Email 的帳號時回應清三個登入 cookie，否則不碰 cookie；前端照 ui-design 重查 `getCurrentSession` 即可分辨                                                                                          | 一致                                                   |
| 驗證信連結的落地頁路徑（ui-design 待決 6）                                   | `{PUBLIC_BASE_URL}/account/verify-email-change#token=<權杖>`，權杖在 fragment                                                                                                                                          | 一致（定案）                                           |

## 常駐文件異動

規劃階段已改好，內容以常駐文件為準；這裡只摘要。

- 常駐文件：`docs/diagrams/architecture/error-codes.mdx`、`docs/diagrams/architecture/endpoint-authorization.mdx`

| 文件                         | 節        | 異動 | 摘要                                                                                                                                                                                                                                                                                |
| :--------------------------- | :-------- | :--- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `error-codes.mdx`            | §通用碼   | 修改 | `VALIDATION_FAILED`、`AUTH_REQUIRED`、`CSRF_FAILED`、`PERMISSION_DENIED` 的端點欄加入新端點；CSRF 放行清單八條                                                                                                                                                                      |
| `error-codes.mdx`            | §account  | 新增 | 六個碼：`ACCOUNT_EMAIL_CHANGE_UNAVAILABLE`（409）、`ACCOUNT_EMAIL_IN_USE`（409）、`ACCOUNT_EMAIL_CHANGE_LIMITED`（429）、`ACCOUNT_EMAIL_CHANGE_COOLDOWN`（429）、`ACCOUNT_EMAIL_CHANGE_NOT_FOUND`（404）、`ACCOUNT_EMAIL_CHANGE_QUEUE_UNAVAILABLE`（503）；開頭的錯誤數改成二十一個 |
| `error-codes.mdx`            | §account  | 修改 | `ACCOUNT_LINK_UNUSABLE`、`ACCOUNT_CURRENT_PASSWORD_INVALID`、`ACCOUNT_REAUTH_LIMITED`、`ACCOUNT_UPDATE_CONFLICT` 的產生位置與端點欄加入換 Email                                                                                                                                     |
| `error-codes.mdx`            | §決策紀錄 | 新增 | 一列                                                                                                                                                                                                                                                                                |
| `endpoint-authorization.mdx` | §端點     | 新增 | 三列：`createEmailChange`、`createEmailChangeResend`（`account.profile.edit`，01 帳號 `E (o)`）、`createEmailChangeVerification`（不檢查、對不到矩陣格）；開頭段改成二十三個端點、CSRF 放行八條                                                                                     |
| `endpoint-authorization.mdx` | §端點     | 修改 | `getCurrentProfile`、`updateCurrentProfile` 的遮蔽欄加上兩個新欄位；`updateCurrentPassword`、`createPasswordLinkRedemption`、`createGoogleLink`、`createGoogleSession` 的出處欄加上取消待驗證的 Email 變更。系統角色與 PRD 格都不變                                                 |
| `endpoint-authorization.mdx` | §決策紀錄 | 新增 | 一列                                                                                                                                                                                                                                                                                |

`backend/openapi.json` 由 `backend-developer` 實作後匯出，本份只以文字定它要有的內容：三個新 operation 都帶 `account` tag；`createEmailChange`、`createEmailChangeResend` 宣告 `201`（`Location` header）、`401`、`403`、`404`（只有 resend）、`409`、`422`、`429`、`503`；`createEmailChangeVerification` 宣告 `204`、`400`、`409`、`422`；`ProfileData` schema 多 `pendingEmailChange`（nullable 的 `PendingEmailChangeData`）與 `emailChangeAvailable`（必填 boolean）。

## createEmailChange

- **Method / Path**：`POST /api/v1/email-changes`
- **模組（tag）**：`account`
- **角色**：平台成員、系統管理員（含 Seeder 管理員）；`require_permission(account.profile.edit)`；只換自己的 Email
- **CSRF**：要（照預設）
- **Cookie**：不設也不清；這一台維持登入到驗證完成
- **服務的 Scenario**：`01-04-S19`、`S20`、`S27`、`S29`、`S31`、`S83`、`S84`、`S91`、`S105`、`S106`、`S111`、`S112`～`S116`、`S120`、`S122`、`S133`、`S134`

### Request

| 位置   | 欄位              | 型別           | 必填 | 驗證                                                                                                                                                                                                                                                             |
| :----- | :---------------- | :------------- | :--- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| cookie | `__Host-ls_at`    | string         | 是   | access token；缺或無效回 `401`                                                                                                                                                                                                                                   |
| header | `X-CSRF-Token`    | string         | 是   | 帶 access cookie 時要與 CSRF cookie 相符，否則 `403 CSRF_FAILED`                                                                                                                                                                                                 |
| body   | `newEmail`        | string         | 是   | 共用型別 `NormalizedEmail`（與 `createRegistration` 的 `email` 同一套）：去前後空白後 1–320 字元；正規化（NFKC、casefold）後不超過 254 字元，否則 `422`、`errors[].code` 為 `email_too_long`；形狀須為 `x@y`、無空白，否則 `email_shape`。驗證後持有正規化後的值 |
| body   | `currentPassword` | string \| null | 否   | 省略或 `null` 皆可；有值時 1–1024 字元（空字串或超長 `422`）。帳號有本地密碼時必須正確，否則 `400`；沒有本地密碼時不看它、不計數                                                                                                                                 |

範例：

```json
{ "newEmail": "Ming.Chen@Example.com", "currentPassword": "Secret123" }
```

### Response

`201`，header `Location: /api/v1/current-profile`；`data` 是 `PendingEmailChangeData`：

| 欄位                       | 型別    | nullable | 說明                                                                                |
| :------------------------- | :------ | :------- | :---------------------------------------------------------------------------------- |
| `email`                    | string  | 否       | 待驗證的新 Email，**完整**、正規化後的值（本人剛輸入的位址）                        |
| `resendAvailableInSeconds` | integer | 否       | 距離可以重新寄送還要幾秒，`0`–`60`；剛送出時是 `60`（冷卻從這一次寄信起算，`S107`） |

```json
{ "email": "ming.chen@example.com", "resendAvailableInSeconds": 60 }
```

成功的副作用：這個帳號原本的待驗證變更（若有）被這一筆取代，舊連結立刻不能用（`S31`、`S83`，不看冷卻）；驗證信排進佇列，只寄到新 Email（`S91`）。登入用的仍是目前的 Email（`S21`、`S22`）。

### 欄位遮蔽

| 欄位                | 誰看不到     | 遮蔽後的值                                        |
| :------------------ | :----------- | :------------------------------------------------ |
| 連結權杖與它的雜湊  | 所有人       | 不回；權杖只出現在寄到新 Email 的信裡             |
| 連結到期時間        | 所有人       | 不回；只回冷卻秒數                                |
| 目前的 Email        | 本回應不帶   | 不回；要看用 `getCurrentProfile` 的 `maskedEmail` |
| `email`（新 Email） | 本人以外的人 | 只回給本人；沒有讀別人待驗證變更的入口            |

沒有依角色而不同的遮蔽。

### 測試集答案隔離

無（見共用約定）。

### 錯誤

依下表由上而下判斷，先命中的回。

| HTTP  | `code`                                   | 觸發條件                                                                                                                                                                                                 | 前端對應                                                                                                        |
| :---- | :--------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------- |
| `403` | `CSRF_FAILED`                            | 帶 access cookie 而 CSRF 驗不過                                                                                                                                                                          | 既有 mutator 處理                                                                                               |
| `401` | `AUTH_REQUIRED`                          | 沒有 access cookie、token 驗不過或過期、登入狀態已撤銷、帳號停用                                                                                                                                         | 延續一次，仍失敗帶到登入頁                                                                                      |
| `403` | `PERMISSION_DENIED`                      | 矩陣把呼叫者系統角色的 `account.profile.edit` 關掉                                                                                                                                                       | 無權限狀態，不重試                                                                                              |
| `409` | `ACCOUNT_EMAIL_CHANGE_UNAVAILABLE`       | 部署沒有設定寄信服務（`S27`）；不寫、不寄、不計數                                                                                                                                                        | 重讀 `getCurrentProfile`，回到一般狀態，Email 列顯示 `profile:emailChange.noMailHint`、「變更」不可點（`S111`） |
| `422` | `VALIDATION_FAILED`                      | body 不是 JSON、缺 `newEmail`、`email_too_long`、`email_shape`、`currentPassword` 為空字串或超長、未宣告欄位                                                                                             | 新 Email 欄下 `profile:emailChange.error.invalid`；其餘欄位依 `errors[].field`                                  |
| `429` | `ACCOUNT_REAUTH_LIMITED`                 | 帳號有本地密碼，這一段登入狀態在三處合計已輸錯 10 次、未滿 30 分鐘；連正確的密碼也回（`S115`）                                                                                                           | 現有密碼欄下「嘗試次數過多，請 30 分鐘後再試」                                                                  |
| `400` | `ACCOUNT_CURRENT_PASSWORD_INVALID`       | 帳號有本地密碼，而 `currentPassword` 省略、`null` 或不相符（`S114`）；計入那 10 次                                                                                                                       | 現有密碼欄下「現有密碼錯誤」                                                                                    |
| `429` | `ACCOUNT_EMAIL_CHANGE_LIMITED`           | 這個帳號這一小時的送出加重新寄送已滿 5 次（`S120`、`S122`）；不寫、不寄                                                                                                                                  | 新 Email 欄下 `profile:emailChange.error.tooMany`，欄位值保留                                                   |
| `409` | `ACCOUNT_EMAIL_IN_USE`                   | 新 Email（正規化後）等於自己目前的 Email（`S84`），或已有任何帳號的 `users.email` 是它（含停用與已匿名化的帳號，`S20`）；別的帳號待驗證中、還沒完成註冊的不算（`S133`、`S134`）。不寫、不寄，但計入 5 次 | 新 Email 欄下 `profile:emailChange.error.inUse`（`S105`、`S106`）                                               |
| `409` | `ACCOUNT_UPDATE_CONFLICT`                | 兩個同時的送出在主鍵撞到，重做一次後又撞到；什麼都不寫                                                                                                                                                   | 區塊級「平台暫時沒有回應，請稍後再試。」，欄位保留                                                              |
| `503` | `ACCOUNT_EMAIL_CHANGE_QUEUE_UNAVAILABLE` | 驗證信排不進佇列（`S29`）；剛寫的那一列還原成送出前的樣子（之前沒有就刪掉，之前有就連同舊連結一起回復可用）；計入 5 次                                                                                   | 區塊級「平台暫時沒有回應，請稍後再試。」，新 Email 欄保留，不進已寄送狀態                                       |
| `409` | `ACCOUNT_EMAIL_CHANGE_UNAVAILABLE`       | 排信的當下回報沒有寄信服務（寄信設定在送出途中被拿掉，`S111`）；同上還原；計入 5 次                                                                                                                      | 同上方第一個 `409`                                                                                              |
| `404` | —                                        | 不適用：路徑沒有資源識別碼                                                                                                                                                                               | —                                                                                                               |

## createEmailChangeResend

- **Method / Path**：`POST /api/v1/email-change-resends`
- **模組（tag）**：`account`
- **角色**：平台成員、系統管理員（含 Seeder 管理員）；`require_permission(account.profile.edit)`；只重寄自己的
- **CSRF**：要（照預設）
- **Cookie**：不設也不清
- **服務的 Scenario**：`01-04-S25`、`S30`、`S80`、`S81`、`S82`、`S107`～`S109`（秒數來源）、`S121`

### Request

| 位置   | 欄位           | 型別   | 必填 | 驗證                                                                           |
| :----- | :------------- | :----- | :--- | :----------------------------------------------------------------------------- |
| cookie | `__Host-ls_at` | string | 是   | access token                                                                   |
| header | `X-CSRF-Token` | string | 是   | 同上                                                                           |
| body   | （空物件）     | object | 是   | 一律 `{}`（`EmailChangeResendRequest`，同 `RefreshRequest`）；有任何欄位 `422` |

不收現有密碼：重新寄送不改任何識別，只把同一個新 Email 的連結換成新的。

### Response

`201`，header `Location: /api/v1/current-profile`；`data` 是 `PendingEmailChangeData`（欄位同 `createEmailChange`），`email` 是同一個待驗證的新 Email、`resendAvailableInSeconds` 是 `60`。

成功的副作用：前一封信的連結立刻不能用（`S80`）；新連結的 30 分鐘從這一次起算（`S81`）。

### 欄位遮蔽

同 `createEmailChange`。

### 測試集答案隔離

無（見共用約定）。

### 錯誤

| HTTP  | `code`                                   | 觸發條件                                                                                                            | 前端對應                                                                                                                    |
| :---- | :--------------------------------------- | :------------------------------------------------------------------------------------------------------------------ | :-------------------------------------------------------------------------------------------------------------------------- |
| `403` | `CSRF_FAILED`                            | 同 `createEmailChange`                                                                                              | 同左                                                                                                                        |
| `401` | `AUTH_REQUIRED`                          | 同上                                                                                                                | 同左                                                                                                                        |
| `403` | `PERMISSION_DENIED`                      | 同上                                                                                                                | 同左                                                                                                                        |
| `409` | `ACCOUNT_EMAIL_CHANGE_UNAVAILABLE`       | 部署沒有設定寄信服務（`S82`）；不寄、不計數，已寄出的連結照常可用                                                   | 重讀 `getCurrentProfile`；待驗證提示保留、不顯示重新寄送                                                                    |
| `422` | `VALIDATION_FAILED`                      | body 不是 JSON 或不是空物件                                                                                         | 不會發生在正常操作                                                                                                          |
| `404` | `ACCOUNT_EMAIL_CHANGE_NOT_FOUND`         | 這個帳號沒有待驗證的 Email 變更，或已過期（被取消、已用掉、過了 30 分鐘）；不計數                                   | 重讀 `getCurrentProfile`，提示消失；不另顯示文案                                                                            |
| `429` | `ACCOUNT_EMAIL_CHANGE_COOLDOWN`          | 距上一次寄信（送出或重新寄送）不到 60 秒（`S25`），或同時的另一次重新寄送先寫入；不寄、不計數。錯誤外層不帶剩餘秒數 | 重讀 `getCurrentProfile`，以 `pendingEmailChange.resendAvailableInSeconds` 重設倒數（`profile:emailChange.resendCooldown`） |
| `429` | `ACCOUNT_EMAIL_CHANGE_LIMITED`           | 這個帳號這一小時已滿 5 次（`S121`）；不寄，前一封的連結照常可用                                                     | 提示下方 `profile:emailChange.error.tooMany`                                                                                |
| `503` | `ACCOUNT_EMAIL_CHANGE_QUEUE_UNAVAILABLE` | 驗證信排不進佇列；那一列回復成前一封的連結與時間，前一封的連結照常可用；計入 5 次                                   | 「平台暫時沒有回應，請稍後再試。」                                                                                          |
| `409` | `ACCOUNT_EMAIL_CHANGE_UNAVAILABLE`       | 排信的當下回報沒有寄信服務；同上回復                                                                                | 同上方第一個 `409`                                                                                                          |

`404` 是呼叫者**自己**沒有那筆資源，不是隱藏別人的資源；本端點沒有任何入口指向別人的待驗證變更，A7 的「看不到的資源回 `404`」在這裡自然成立。

## createEmailChangeVerification

- **Method / Path**：`POST /api/v1/email-change-verifications`
- **模組（tag）**：`account`
- **角色**：不檢查；持有驗證連結權杖的人。已登入（任何帳號）與未登入都可以呼叫，不讀登入身分，也不看部署有沒有寄信服務
- **CSRF**：在 `CSRF_EXEMPT_OPERATIONS`，不驗
- **Cookie**：成功時，只在這一台送來的 refresh cookie（`__Host-ls_rt`）對得到**被換 Email 那個帳號**的登入狀態時，清三個登入 cookie（`__Host-ls_at`、`__Host-ls_rt`、`__Host-ls_csrf`）；這一台沒有登入，或登入的是另一個帳號時不碰 cookie（規格 01-04 Q50）。失敗時一律不碰 cookie。refresh cookie 只用來做這個判斷，不當成授權依據
- **服務的 Scenario**：`01-04-S23`、`S24`、`S28`、`S32`～`S36`、`S73`（後兩者靠前端依登入與否選按鈕）、`S76`、`S78`、`S79`、`S80`、`S81`、`S87`、`S89`（使用者那一半）、`S110`、`S123`～`S125`、`S127`～`S132`、`S135`；`01-05-S15`；`01-03-S54`

### Request

| 位置   | 欄位           | 型別   | 必填 | 驗證                                                                                                                                           |
| :----- | :------------- | :----- | :--- | :--------------------------------------------------------------------------------------------------------------------------------------------- |
| body   | `token`        | string | 是   | 1–512 字元（`EmailChangeVerificationRequest`，形狀同 `RegistrationVerificationRequest`）；字元集不檢查，形狀不對的權杖得到與查不到相同的 `400` |
| cookie | `__Host-ls_rt` | string | 否   | 有就用來判斷這一台是不是被換 Email 的帳號                                                                                                      |

```json
{ "token": "q2b9…（信中連結 fragment 裡的值）" }
```

信中連結是 `{PUBLIC_BASE_URL}/account/verify-email-change#token=<權杖>`。權杖放在 fragment，不會送到靜態主機或代理，也不會出現在 `Referer`。前端落地頁讀出後從網址移除，以本端點送一次。

### Response

`204`，沒有 body。**envelope 例外的理由**：成功沒有任何資料要回。換好的 Email 在這一台不會再用到，因為被換 Email 的帳號此刻已經全部登出；前端只依狀態碼導向登入頁（規格 Q29，不顯示說明）。

成功的副作用，一筆交易內全部生效或全部不生效（規格 01-05 §這些改動要麼全部生效）：

- `users.email` 換成新 Email、`credential_version` 加一；只有新 Email 能登入（`S23`）
- 那筆待驗證的變更刪掉，同一條連結再送一次回 `400`
- 這個帳號所有未使用的一次性連結（重設、受邀設定密碼）作廢（`S87`）
- 這個帳號所有裝置的登入狀態撤銷，不記登出（`S24`、`01-05-S15`）；其他裝置的下一個請求回 `401`

### 欄位遮蔽

| 欄位                          | 誰看不到 | 遮蔽後的值                 |
| :---------------------------- | :------- | :------------------------- |
| 新、舊 Email 與帳號的任何資料 | 所有人   | 不回；`204` 沒有 body      |
| 連結不能用的原因              | 所有人   | 一律同一個 `400`，不分原因 |

### 測試集答案隔離

無（見共用約定）。

### 錯誤

| HTTP  | `code`                    | 觸發條件                                                                                                                                                                                                                                                                                                                                                             | 前端對應                                                                                                                          |
| :---- | :------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------- |
| `422` | `VALIDATION_FAILED`       | body 不是 JSON、缺 `token`、空字串、超過 512 字元、未宣告欄位                                                                                                                                                                                                                                                                                                        | 同 `400`：失效面板                                                                                                                |
| `400` | `ACCOUNT_LINK_UNUSABLE`   | 權杖查不到（含形狀不對）、已過期（`S33`）、被新的送出或重新寄送蓋掉（`S32`、`S80`）、已被取消（改密碼、設密碼、重設、連結 Google，`S123`～`S125`、`01-03-S54`；系統管理員改 Email 或停用，`S89`）、已用過；帳號停用或已匿名化（`S79`）；新 Email 等於目前的或已被別的帳號占用（`S78`、`S135`，含撞到 `users.email` 唯一限制）。不分原因同一個碼（`S34`），什麼都不改 | 失效面板「連結無法使用，請重新申請」，副標「連結無效」；按鈕依登入與否「回個人設定」／「前往登入」（`S35`、`S36`、`S73`、`S110`） |
| `409` | `ACCOUNT_UPDATE_CONFLICT` | 讀到帳號之後、寫入之前，帳號的 Email 或 `credential_version` 被別的請求改掉；rollback，連結照常可用                                                                                                                                                                                                                                                                  | 副標「連結尚未確認」加「平台暫時沒有回應，請稍後再試。」與「重試」（`S127`）；重試以同一個權杖再送一次（`S128`）                  |
| `5xx` | `INTERNAL_ERROR` 等       | 交易中任何一步失敗（例如撤銷登入狀態失敗）；rollback，連結照常可用                                                                                                                                                                                                                                                                                                   | 同 `409`                                                                                                                          |

`404`：不適用。連結不能用是 `400`，與既有的一次性連結（`createRegistrationVerification`、`createPasswordLinkRedemption`）同一個碼與語意，前端沿用同一套失效面板。

## getCurrentProfile（修改）

- **Method / Path**：`GET /api/v1/current-profile`
- **模組（tag）**：`account`
- **角色**：不變：平台成員、系統管理員（含 Seeder 管理員）；`require_permission(account.profile.view)`；只讀自己的帳號
- **服務的 Scenario**（本次新增的）：`01-04-S26`（`emailChangeAvailable`）、`S117`～`S119`、`S126`；`S107`～`S109` 的秒數來源

### Request

不變：沒有 path、query 或 body。

### Response

`200`，`data` 是 `ProfileData`。原有六欄不變（`name`、`contactInfo`、`maskedEmail`、`hasPassword`、`googleLinked`、`googleEmail`，定義見 #867 的契約），加兩欄：

| 欄位                   | 型別                     | nullable | 說明                                                                                                                                                                                                   |
| :--------------------- | :----------------------- | :------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pendingEmailChange`   | `PendingEmailChangeData` | 是       | 這個帳號還沒過期的待驗證 Email 變更；沒有、已過期、已用掉或已被取消時是 `null`（`S119`、`S126`）。欄位同 `createEmailChange` 的回應；`resendAvailableInSeconds` 以後端現在時間算，`0` 表示可以重新寄送 |
| `emailChangeAvailable` | boolean                  | 否       | 這個部署能不能自行換 Email（有沒有設定寄信服務）；`false` 時「變更」不可點並顯示 Q21 那一行（`S26`）。`pendingEmailChange` 不受它影響，照常回                                                          |

範例（有待驗證的變更，20 秒前寄出）：

```json
{
  "name": "陳小明",
  "contactInfo": "",
  "maskedEmail": "ms.***@gmail.com",
  "hasPassword": true,
  "googleLinked": false,
  "googleEmail": null,
  "pendingEmailChange": { "email": "ming.chen@example.com", "resendAvailableInSeconds": 40 },
  "emailChangeAvailable": true
}
```

新增欄位，不是 BREAKING：既有前端不讀它們也照常運作；`frontend/src/api/` 重新產生後型別多兩個欄位。

### 欄位遮蔽

在 #867 的四列之外加：

| 欄位                       | 誰看不到     | 遮蔽後的值                                                                    |
| :------------------------- | :----------- | :---------------------------------------------------------------------------- |
| `pendingEmailChange.email` | 本人以外的人 | 只回本人的；完整顯示（本人輸入的新 Email），目前的 Email 仍只回 `maskedEmail` |
| 連結權杖、雜湊與到期時間   | 所有人       | 不回                                                                          |

### 測試集答案隔離

無。

### 錯誤

不變（`401`、`403`、`5xx`）。

## updateCurrentProfile（修改）

回應的 `data` 是同一個 `ProfileData`，所以也多上述兩欄；request、角色、錯誤都不變。

## updateCurrentPassword、createPasswordLinkRedemption、createGoogleLink、createGoogleSession（修改行為）

四個端點的 request、response、角色與錯誤碼都不變，只多一個在同一筆交易內的副作用：**成功時刪掉那個帳號待驗證的 Email 變更**。改動失敗、rollback 時，待驗證的變更也還在。

| operationId                    | 何時取消                                                                                                     | 規格                                    |
| :----------------------------- | :----------------------------------------------------------------------------------------------------------- | :-------------------------------------- |
| `updateCurrentPassword`        | 改密碼成功、第一次設密碼成功                                                                                 | 01-04 Q48、`S123`、`S124`、`S126`       |
| `createPasswordLinkRedemption` | 用重設連結或受邀連結設定密碼成功                                                                             | 01-03 §設定新密碼 第 16 條、`01-03-S54` |
| `createGoogleLink`             | 從個人設定連結 Google 成功                                                                                   | 01-04 Q48、`S125`                       |
| `createGoogleSession`          | 只有**自動連結**那一支：Email 相同、還沒連結的帳號第一次用 Google 登入並被連上時；已連結帳號的一般登入不動它 | system-design T3（依維護者授權採用）    |

前端：`updateCurrentPassword` 成功後使 `getCurrentProfile` 失效，提示才會消失（`ui-design.md` §狀態管理 已寫）；另外三支成功後全部登入狀態都已失效，不必另處理。

### 給 01-01 的移交

`createGoogleSession` 的自動連結取消待驗證的 Email 變更，是依 Q48 的原則延伸、規格 01-01 沒有寫的行為。本次**不新增 01-01 的 Scenario**，以後端整合測試（`test_email_change_cancellation.py`）驗證。由 `ops` 在歸檔時記為移交：規格 01-01 §用 Google 帳號登入 的自動連結要補一句「同時取消待驗證的 Email 變更」，由 `spec-writing` 處理。

## 錯誤碼總表（本次新增）

訊息鍵與兩種語言的訊息；前端不顯示後端訊息，這裡是給 API 文件與 log 的。

| `code`                                   | HTTP  | 訊息鍵                                   | zh-TW                                   | en                                                        |
| :--------------------------------------- | :---- | :--------------------------------------- | :-------------------------------------- | :-------------------------------------------------------- |
| `ACCOUNT_EMAIL_CHANGE_UNAVAILABLE`       | `409` | `account.email_change_unavailable`       | 目前不開放自行變更 Email                | `Changing your own email is not available.`               |
| `ACCOUNT_EMAIL_IN_USE`                   | `409` | `account.email_in_use`                   | 這個電子郵件已被使用，請換一個          | `This email is already in use. Try a different one.`      |
| `ACCOUNT_EMAIL_CHANGE_LIMITED`           | `429` | `account.email_change_limited`           | 變更電子郵件的次數過多，請 1 小時後再試 | `Too many email change requests. Try again in an hour.`   |
| `ACCOUNT_EMAIL_CHANGE_COOLDOWN`          | `429` | `account.email_change_cooldown`          | 請稍候再重新寄送驗證信                  | `Please wait before resending the verification email.`    |
| `ACCOUNT_EMAIL_CHANGE_NOT_FOUND`         | `404` | `account.email_change_not_found`         | 沒有待驗證的 Email 變更                 | `There is no pending email change.`                       |
| `ACCOUNT_EMAIL_CHANGE_QUEUE_UNAVAILABLE` | `503` | `account.email_change_queue_unavailable` | 平台暫時沒有回應，請稍後再試。          | `The platform is not responding. Please try again later.` |

六個都定義在 `app/modules/account/service/errors.py`、不帶參數，經 `handle_app_error` 轉成錯誤外層（`data: null`）。`ACCOUNT_EMAIL_CHANGE_UNAVAILABLE` 的中文取自規格 01-04 Q22，`ACCOUNT_EMAIL_IN_USE` 與 `ACCOUNT_EMAIL_CHANGE_LIMITED` 的兩種語言取自 Q41 與 Q47。另外兩個碼沒有規格字面：`COOLDOWN` 與 `NOT_FOUND` 在畫面上不顯示（前端重讀個人資料）；`QUEUE_UNAVAILABLE` 沿用 Q9 那一句。
