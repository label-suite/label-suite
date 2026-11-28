# Spec Delta

## RENAMED Requirements

- FROM: `### Requirement: 四個登入相關的寫入端點放行`
- TO: `### Requirement: 五個登入相關的寫入端點放行`

## MODIFIED Requirements

### Requirement: 五個登入相關的寫入端點放行

`POST /api/v1/sessions`、`POST /api/v1/session-refreshes`、`POST /api/v1/google-sessions`、`POST /api/v1/registration-verifications` 與 `DELETE /api/v1/current-session` SHALL 不做 CSRF 驗證，即使帶著登入 cookie；其餘帶 `__Host-ls_at` 的寫入（含 `POST /api/v1/registrations`）MUST 驗證。四個 `POST` 只接受 `application/json`。

來源：ADR-004 D3；security-agent-rules S2；login-auth-guard `system-design.md` §技術待決 T2；`api-contract.md` §共用約定；self-register clarification D5（`createRegistrationVerification` 放行，理由同 `createSession`；`createRegistration` 不放行）。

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
