# Spec Delta

## RENAMED Requirements

- FROM: `### Requirement: 七個登入相關的寫入端點放行`
- TO: `### Requirement: 八個登入與一次性連結的寫入端點放行`

## MODIFIED Requirements

### Requirement: 八個登入與一次性連結的寫入端點放行

`POST /api/v1/sessions`、`POST /api/v1/session-refreshes`、`POST /api/v1/google-sessions`、`POST /api/v1/registration-verifications`、`POST /api/v1/password-link-checks`、`POST /api/v1/password-link-redemptions`、`POST /api/v1/email-change-verifications` 與 `DELETE /api/v1/current-session` SHALL 不做 CSRF 驗證，即使帶著登入 cookie；其餘帶 `__Host-ls_at` 的寫入（含 `POST /api/v1/registrations`、`POST /api/v1/password-reset-requests`、`POST /api/v1/email-changes` 與 `POST /api/v1/email-change-resends`）MUST 驗證。七個 `POST` 只接受 `application/json`。

來源：ADR-004 D3；security-agent-rules S2；login-auth-guard `system-design.md` §技術待決 T2；`api-contract.md` §共用約定；self-register clarification D5（`createRegistrationVerification` 放行，理由同 `createSession`；`createRegistration` 不放行）；reset-password clarification D14（`createPasswordLinkCheck`、`createPasswordLinkRedemption` 放行，理由同 `createRegistrationVerification`；`createPasswordResetRequest` 不放行）；規格 01-04 §換 Email 第 8 條、email-change `api-contract.md` §共用約定 CSRF（`createEmailChangeVerification` 放行，理由同 `createRegistrationVerification`；`createEmailChange`、`createEmailChangeResend` 不放行）。

#### Scenario: 放行清單不需 CSRF 標頭

- **WHEN** 帶著已過期 access cookie、沒有 `X-CSRF-Token` 的呼叫端依序送出延續與登出
- **THEN** 兩個請求都沒有回覆 `403 CSRF_FAILED`

#### Scenario: 已登入時再送登入不被 CSRF 擋下

- **WHEN** 帶有效登入 cookie、沒有 `X-CSRF-Token` 的呼叫端以正確帳密送出 `POST /api/v1/sessions`
- **THEN** 系統回覆 `201`

#### Scenario: 已登入時點驗證連結不被 CSRF 擋下

- **WHEN** 帶有效登入 cookie、沒有 `X-CSRF-Token` 的呼叫端以可用的權杖送出 `POST /api/v1/registration-verifications`
- **THEN** 系統回覆 `201`，不是 `403 CSRF_FAILED`

#### Scenario: 帶登入 cookie 送出註冊要帶 CSRF 標頭

- **WHEN** 帶有效登入 cookie、沒有 `X-CSRF-Token` 的呼叫端送出一筆合格的 `POST /api/v1/registrations`
- **THEN** 系統回覆 `403`，`code` 為 `"CSRF_FAILED"`，沒有記下待驗證的請求

#### Scenario: 沒有登入 cookie 送出註冊不驗 CSRF

- **WHEN** 有設定寄信服務，沒有任何 cookie 的呼叫端送出一筆合格的 `POST /api/v1/registrations`
- **THEN** 系統回覆 `202`

#### Scenario: 帶著舊 cookie 檢查與使用一次性連結不被 CSRF 擋下

- **WHEN** 帶著已過期 access cookie、沒有 `X-CSRF-Token` 的呼叫端以可用的連結依序送出 `POST /api/v1/password-link-checks` 與 `POST /api/v1/password-link-redemptions`
- **THEN** 前者回覆 `200`、後者回覆 `200`，兩者都不是 `403 CSRF_FAILED`

#### Scenario: 帶登入 cookie 送出重設申請要帶 CSRF 標頭

- **WHEN** 帶有效登入 cookie、沒有 `X-CSRF-Token` 的呼叫端送出 `POST /api/v1/password-reset-requests`
- **THEN** 系統回覆 `403`，`code` 為 `"CSRF_FAILED"`，沒有記下申請、沒有交出任何信

#### Scenario: 沒有登入 cookie 送出重設申請不驗 CSRF

- **WHEN** 沒有任何 cookie 的呼叫端送出 body 為 `{"email": "owner@example.com"}` 的 `POST /api/v1/password-reset-requests`
- **THEN** 系統回覆 `202`

#### Scenario: 一次性連結的兩個端點只收 JSON

- **WHEN** 以 `Content-Type: application/x-www-form-urlencoded` 送出 `POST /api/v1/password-link-checks`
- **THEN** 系統回覆 `422`，`code` 為 `"VALIDATION_FAILED"`

#### Scenario: 已登入時點換 Email 驗證連結不被 CSRF 擋下

- **WHEN** 帶有效登入 cookie、沒有 `X-CSRF-Token` 的呼叫端以可用的換 Email 權杖送出 `POST /api/v1/email-change-verifications`
- **THEN** 系統回覆 `204`，不是 `403 CSRF_FAILED`

#### Scenario: 帶登入 cookie 送出新 Email 與重新寄送要帶 CSRF 標頭

- **WHEN** 帶有效登入 cookie、沒有 `X-CSRF-Token` 的呼叫端分別送出合格的 `POST /api/v1/email-changes` 與 `POST /api/v1/email-change-resends`
- **THEN** 兩者都回覆 `403`，`code` 為 `"CSRF_FAILED"`，沒有建立或改動待驗證變更、沒有交出任何信
