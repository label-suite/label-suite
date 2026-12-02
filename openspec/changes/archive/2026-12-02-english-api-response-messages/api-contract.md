# API Contract

## 端點總覽

盤點以 [OpenAPI 的 paths](../../../../backend/openapi.json) 為準。正式 `/api/v1` 有 23 個操作，19 個宣告 JSON 成功外層，4 個回 `204`。各操作的請求 schema、成功資料型別、cookie、授權與遮蔽繼續沿用原契約。「本人」指具有對應權限的登入平台成員或系統管理員（含 Seeder 管理員）。

| Method | Path                                 | operationId                      | 模組（tag） | 角色／條件                                                   | 成功 HTTP／schema                         | 宣告的額外錯誤 HTTP               | 欄位遮蔽                                        |
| :----- | :----------------------------------- | :------------------------------- | :---------- | :----------------------------------------------------------- | :---------------------------------------- | :-------------------------------- | :---------------------------------------------- |
| GET    | `/api/v1/auth-options`               | `getAuthOptions`                 | `account`   | 公開                                                         | `200 LoginOptionsDataResponse`            | 無                                | 無                                              |
| PUT    | `/api/v1/current-password`           | `updateCurrentPassword`          | `account`   | 本人，`account.profile.edit`                                 | `204` 無內容                              | 400、401、403、409、422、429      | 無                                              |
| GET    | `/api/v1/current-profile`            | `getCurrentProfile`              | `account`   | 本人，`account.profile.view`                                 | `200 ProfileDataResponse`                 | 401、403                          | 本人目前 Email 部分遮蔽為 `maskedEmail`         |
| PATCH  | `/api/v1/current-profile`            | `updateCurrentProfile`           | `account`   | 本人，`account.profile.edit`                                 | `200 ProfileDataResponse`                 | 401、403、422                     | 同 `getCurrentProfile`                          |
| DELETE | `/api/v1/current-session`            | `deleteCurrentSession`           | `account`   | 呼叫者，只結束這台登入狀態及清 cookie                        | `204` 無內容                              | 無                                | 無                                              |
| GET    | `/api/v1/current-session`            | `getCurrentSession`              | `account`   | 登入本人                                                     | `200 SessionDataResponse`                 | 401                               | 無依角色遮蔽，只回本人允許的 session 資料       |
| POST   | `/api/v1/email-change-resends`       | `createEmailChangeResend`        | `account`   | 本人，`account.profile.edit`                                 | `201 PendingEmailChangeDataResponse`      | 401、403、409、422、429、503      | 同 `createEmailChange`                          |
| POST   | `/api/v1/email-change-verifications` | `createEmailChangeVerification`  | `account`   | 持有換 Email 驗證權杖者                                      | `204` 無內容                              | 400、409、422                     | 無                                              |
| POST   | `/api/v1/email-changes`              | `createEmailChange`              | `account`   | 本人，`account.profile.edit`                                 | `201 PendingEmailChangeDataResponse`      | 400、401、403、409、422、429、503 | 無依角色遮蔽，只回本人申請的新 Email 與冷卻時間 |
| GET    | `/api/v1/google-authorization`       | `getGoogleAuthorization`         | `account`   | 公開                                                         | `200 GoogleAuthorizationDataResponse`     | 409                               | 無，PKCE verifier 留在 httpOnly cookie          |
| POST   | `/api/v1/google-link-authorizations` | `createGoogleLinkAuthorization`  | `account`   | 本人，`account.profile.edit`                                 | `200 GoogleAuthorizationDataResponse`     | 400、401、403、409、422、429      | 無，流程內部狀態留在 httpOnly cookie            |
| POST   | `/api/v1/google-links`               | `createGoogleLink`               | `account`   | 本人，`account.profile.edit`，須符合 Google 流程 cookie 綁定 | `204` 無內容                              | 400、401、403、409、422           | 無                                              |
| POST   | `/api/v1/google-sessions`            | `createGoogleSession`            | `account`   | 持有同一瀏覽器 Google 流程 cookie 者                         | `201 SessionDataResponse`                 | 400、401、409、422                | 無依角色遮蔽，只回本人允許的 session 資料       |
| GET    | `/api/v1/health`                     | `getHealth`                      | `health`    | 公開                                                         | `200 HealthDataResponse`                  | 503                               | 無                                              |
| GET    | `/api/v1/notification-preferences`   | `getNotificationPreferences`     | `account`   | 本人，`account.profile.view`                                 | `200 NotificationPreferencesDataResponse` | 401、403                          | 無                                              |
| PUT    | `/api/v1/notification-preferences`   | `updateNotificationPreferences`  | `account`   | 本人，`account.profile.edit`                                 | `200 NotificationPreferencesDataResponse` | 401、403、422                     | 無                                              |
| POST   | `/api/v1/password-link-checks`       | `createPasswordLinkCheck`        | `account`   | 持有重設或設定密碼權杖者                                     | `200 PasswordLinkCheckDataResponse`       | 400、422                          | 無，連結可用時只回用途                          |
| POST   | `/api/v1/password-link-redemptions`  | `createPasswordLinkRedemption`   | `account`   | 持有重設或設定密碼權杖者                                     | `200 PasswordLinkRedemptionDataResponse`  | 400、422                          | 無，回應沒有帳號資料                            |
| POST   | `/api/v1/password-reset-requests`    | `createPasswordResetRequest`     | `account`   | 公開                                                         | `202 PasswordResetAcceptedDataResponse`   | 422                               | 無，`data` 為空物件                             |
| POST   | `/api/v1/registration-verifications` | `createRegistrationVerification` | `account`   | 持有註冊驗證權杖者                                           | `201 SessionDataResponse`                 | 400、422                          | 無依角色遮蔽，只回本人允許的 session 資料       |
| POST   | `/api/v1/registrations`              | `createRegistration`             | `account`   | 公開                                                         | `202 RegistrationAcceptedDataResponse`    | 409、422、503                     | 無依角色遮蔽，只回正規化的 Email                |
| POST   | `/api/v1/session-refreshes`          | `createSessionRefresh`           | `account`   | 持有 refresh cookie 且帳號啟用者                             | `201 SessionDataResponse`                 | 401、409、422                     | 無依角色遮蔽，只回本人允許的 session 資料       |
| POST   | `/api/v1/sessions`                   | `createSession`                  | `account`   | 公開，須驗證送來的登入憑證                                   | `201 SessionDataResponse`                 | 401、422、429                     | 無依角色遮蔽，只回本人允許的 session 資料       |

表中每個操作也宣告共用的 `404 NOT_FOUND`、`405 METHOD_NOT_ALLOWED`、`406 NOT_ACCEPTABLE`、`500 INTERNAL_ERROR`。既有額外錯誤的碼、觸發條件與會回傳的操作詳見[錯誤碼常駐清單](../../../../docs/diagrams/architecture/error-codes.mdx)。[端點授權常駐清單](../../../../docs/diagrams/architecture/endpoint-authorization.mdx)列出角色，上表所有操作均不讀任務、資料集或測試集答案。

## 共用請求

| 位置   | 欄位              | 型別   | 必填 | 驗證                                                                                  |
| :----- | :---------------- | :----- | :--- | :------------------------------------------------------------------------------------ |
| Header | `Accept-Language` | string | 否   | 支援 `en`、`zh-TW` 及既有語言映射，依權重及標頭順序選擇。不支援或格式錯誤的項目略過。 |

前端 HTTP client 繼續傳送介面語言。其他請求欄位的型別、驗證與必填狀態見 [OpenAPI 各操作](../../../../backend/openapi.json)。

## 共用回應

| 類型                          | 外層資料                                                                       | 外層 `message`       | `Content-Language`                  |
| :---------------------------- | :----------------------------------------------------------------------------- | :------------------- | :---------------------------------- |
| `200`、`201`、`202` JSON 成功 | `success: true`、`code: "OK"`、`message`、`data`、`timestamp`、`traceId`       | `Success`            | `en`                                |
| 一般 HTTP 錯誤                | 相同欄位加上 `errors`，`success: false`、`data: null`，只有 `422` 帶逐欄位陣列 | 語言協商結果         | `en` 或 `zh-TW`，依外層訊息實際語言 |
| `406 NOT_ACCEPTABLE`          | 錯誤外層                                                                       | `不支援所要求的語言` | `zh-TW`                             |
| `204` 成功                    | 無 body                                                                        | 無                   | 無需以此標頭表示外層語言            |

- 沒送或送出空白 `Accept-Language`，一般錯誤用英文。選中 `*` 時依 `en`、`zh-TW` 的順序挑未被 `q=0` 拒絕的語系。
- 中文介面以 `zh-TW` 送出請求，成功外層的訊息仍為 `Success`，一般錯誤外層採用繁中。所有錯誤的 `code` 維持現有值，`422` 的 `errors[].message` 維持英文。
- 只有 `/api/v1` 的非預檢請求會在語言協商失敗時回 `406`。文件資源、其他非 `/api/v1` 路徑與 CORS 預檢繞過語言協商。共用錯誤外層在無協商結果時採用英文預設。
- **BREAKING** 依賴中文成功字面值，或在未指定語言時依賴繁中一般錯誤字面值的 API 呼叫端會收到英文。前端按原方式取成功 `data` 並顯示翻譯後的錯誤。
- 共用語言規則以英文寫進 OpenAPI 的共用說明，使用原匯出流程同步後端及文件站副本。欄位型別與操作識別字不變。

## 常駐文件異動

錯誤碼、觸發條件、授權及遮蔽均沿用常駐清單。共用語言行為由相應的規則及架構文件同步記錄。
