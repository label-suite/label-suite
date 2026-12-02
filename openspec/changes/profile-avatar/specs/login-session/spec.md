## MODIFIED Requirements

### Requirement: 延續登入狀態

持有有效 `__Host-ls_rt` 的呼叫端 SHALL 能以 `POST /api/v1/session-refreshes`、body `{}` 延續同一段登入狀態：成功回 `201`、`Location: /api/v1/current-session`，重設三個 cookie（新的 refresh token），`data` 欄位同登入，頭像取自目前本人資料。請求沒有 refresh cookie 時 SHALL 回 `401 AUTH_REQUIRED`（沒有登入狀態可延續，不是被動登出）；帳號停用或已匿名化時 MUST 拒絕且不發新憑證。

來源：01-04「上傳頭像後側欄立刻更新」，規格 01-05 §延續登入狀態與疑似被盜用、§帳號被停用或重新啟用 第 2 條；ADR-004 D1；`api-contract.md` §createSessionRefresh。

#### Scenario: 延續成功

- **WHEN** 使用者的 access token 已過期、refresh token 仍有效，送出 `POST /api/v1/session-refreshes`，body 為 `{}`
- **THEN** 系統回覆 `201`，`data.user` 恰好含 `id`、`name`、`email`、`role`、`avatarUrl` 五欄，最後一欄為目前版本，沒有自訂圖時為 null
- **AND** 回應設定的 `__Host-ls_rt` 與請求帶來的不同，之後以新 cookie 送出 `GET /api/v1/current-session` 回覆 `200`

#### Scenario: 停用的帳號不能延續

- **WHEN** 帳號在登入後被停用，它的 refresh token 尚未用過，送出延續
- **THEN** 系統回覆 `401`，`code` 為 `"ACCOUNT_SESSION_INVALID"`，回應清掉三個登入 cookie，沒有發新憑證

#### Scenario: 延續的 body 只收空物件

- **WHEN** 送出延續，body 為 `{"sid": "x"}`
- **THEN** 系統回覆 `422`，`code` 為 `"VALIDATION_FAILED"`

#### Scenario: 沒有 refresh cookie 時延續回 AUTH_REQUIRED

- **WHEN** 沒有任何 cookie 的呼叫端送出 `POST /api/v1/session-refreshes`，body 為 `{}`
- **THEN** 系統回覆 `401`，`code` 為 `"AUTH_REQUIRED"`，不是 `ACCOUNT_SESSION_EXPIRED` 或 `ACCOUNT_SESSION_INVALID`

#### Scenario: 延續登入狀態失敗不計次

- **WHEN** 同一個呼叫端以同一張已失效的 refresh token 連續送出 20 次延續
- **THEN** 20 次都回覆 `401 ACCOUNT_SESSION_INVALID`，沒有任何一次回覆 `429` 或其他鎖定的碼
