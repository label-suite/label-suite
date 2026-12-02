# Spec Delta

## MODIFIED Requirements

### Requirement: 成功回應包一層六欄位外層

系統 SHALL 讓 `/api/v1` 的 JSON 成功回應外層恰好含 `success`、`code`、`message`、`data`、`timestamp`、`traceId` 六個欄位。`success` 為 `true`、`code` 為 `"OK"`、`message` 為 `"Success"`，端點資料放在 `data`。`204` 成功回應 MUST 無 body。契約明列的檔案及串流回應也屬成功外層的例外。

來源：ADR-003 D5、api-agent-rules A1、login-auth-guard PL3、[#910](https://github.com/label-suite/label-suite/issues/910) §驗收條件。

#### Scenario: 成功回應包含六個外層欄位

- **WHEN** 呼叫端送出 `GET /api/v1/health`，資料庫可以連線
- **THEN** 系統回覆 `200`，body 的頂層欄位恰好是 `success`、`code`、`message`、`data`、`timestamp`、`traceId`
- **AND** `success` 為 `true`、`code` 為 `"OK"`、`message` 為 `"Success"`、`traceId` 為非空字串

#### Scenario: 登出的 204 沒有 body

- **WHEN** 呼叫端送出 `DELETE /api/v1/current-session`
- **THEN** 系統回覆 `204`，回應 body 長度為 0
- **AND** 回應帶 `X-Correlation-ID` 標頭

#### Scenario: 無內容操作仍回 204

- **WHEN** 呼叫端成功登出、變更密碼、完成 Google 帳號連結或驗證 Email 變更
- **THEN** 系統回覆 `204`，回應 body 長度為 0
