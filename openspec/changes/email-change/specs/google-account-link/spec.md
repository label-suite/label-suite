# Spec Delta

## MODIFIED Requirements

### Requirement: 開始連結時驗證現有密碼

帳號有本地密碼時，`POST /api/v1/google-link-authorizations` SHALL 以 body 的 `currentPassword` 驗證現有密碼，正確才建立連結流程。錯誤或省略 SHALL 回 `400 ACCOUNT_CURRENT_PASSWORD_INVALID`，畫面在欄位下方顯示「現有密碼錯誤」；這一段登入狀態被暫停時 SHALL 回 `429 ACCOUNT_REAUTH_LIMITED`，即使密碼正確也一樣；兩者都不設流程 cookie、停在確認步驟，輸錯次數與改密碼、送出新 Email 三處合計。帳號沒有本地密碼時 MUST NOT 要求現有密碼。

來源：規格 01-04 §連結 Google 帳號 第 2 條、§密碼設定 第 11 條、§換 Email 第 13 條、Q37、Q38、Q45；Scenario「現有密碼正確才前往 Google」（01-04-S93）、「連結前現有密碼錯誤」（S94）、「被擋下時連結 Google 也擋」（S98）；`api-contract.md` §createGoogleLinkAuthorization。

#### Scenario: 現有密碼正確才前往 Google

- **WHEN** 現有密碼欄已展開，使用者輸入正確的現有密碼，點「確認並前往 Google」
- **THEN** 只送出 1 次 `POST /api/v1/google-link-authorizations`，body 的 `currentPassword` 是剛輸入的值，回覆 `200` 並設定 `__Host-ls_oidc`
- **AND** 畫面顯示「正在前往 Google 驗證…」，「確認並前往 Google」在離開頁面前維持停用，瀏覽器以整頁導覽前往 `data.authorizationUrl`

#### Scenario: 連結前現有密碼錯誤

- **WHEN** 現有密碼欄已展開，使用者輸入錯的現有密碼，點「確認並前往 Google」
- **THEN** `POST /api/v1/google-link-authorizations` 回覆 `400`，`code` 為 `"ACCOUNT_CURRENT_PASSWORD_INVALID"`，回應沒有設定 `__Host-ls_oidc`，`data` 為 `null`
- **AND** 欄位下方以 `role="alert"` 顯示「現有密碼錯誤」，畫面沒有前往 Google，仍停在確認步驟
- **AND** `GET /api/v1/current-profile` 的 `data.googleLinked` 仍為 `false`、`data.hasPassword` 仍為 `true`

#### Scenario: 有本地密碼卻沒送現有密碼就開始連結

- **WHEN** 有本地密碼、還沒連結 Google 的呼叫端送出 `POST /api/v1/google-link-authorizations`，body 為 `{}`
- **THEN** 系統回覆 `400`，`code` 為 `"ACCOUNT_CURRENT_PASSWORD_INVALID"`，沒有設定 `__Host-ls_oidc`

#### Scenario: 被擋下時連結 Google 也擋

- **WHEN** 同一段登入狀態因現有密碼輸錯 10 次被擋下、還不到 30 分鐘，使用者在連結 Google 的確認步驟輸入正確的現有密碼，點「確認並前往 Google」
- **THEN** `POST /api/v1/google-link-authorizations` 回覆 `429`，`code` 為 `"ACCOUNT_REAUTH_LIMITED"`，回應沒有 `Retry-After` 標頭，也沒有設定 `__Host-ls_oidc`
- **AND** 欄位下方顯示「嘗試次數過多，請 30 分鐘後再試」，畫面沒有前往 Google

#### Scenario: 沒有本地密碼的帳號開始連結不需現有密碼

- **WHEN** 這個部署有設定 Google 登入，沒有本地密碼、還沒連結 Google 的帳號送出 `POST /api/v1/google-link-authorizations`，body 為 `{}`
- **THEN** 系統回覆 `200`，`data.authorizationUrl` 的 `state` 以 `link.` 開頭，並設定 `__Host-ls_oidc`

## ADDED Requirements

### Requirement: 連結 Google 成功取消待驗證的 Email 變更

從個人設定完成連結 Google 成功時，系統 SHALL 在同一件事裡取消這個帳號待驗證的 Email 變更；之後點那封驗證信的連結 MUST 顯示連結無法使用的面板、Email 沒有換掉。完成連結失敗時待驗證的變更 MUST 維持可用。

來源：規格 01-04 §換 Email 第 16 條、§卡控機制、Q48；Scenario 01-04-S125；`api-contract.md` §createGoogleLink（修改行為）。

#### Scenario: 連結 Google 取消待驗證的換 Email

- **WHEN** 使用者有一筆待驗證的 Email 變更，之後在這一頁連結 Google 帳號成功（`POST /api/v1/google-links` 回覆 `204`），重新登入前先點開那封驗證信的連結
- **THEN** `POST /api/v1/email-change-verifications` 回覆 `400 ACCOUNT_LINK_UNUSABLE`，顯示連結無法使用的面板，Email 沒有換掉

#### Scenario: 完成連結失敗時待驗證的變更還在

- **WHEN** 使用者有一筆待驗證的 Email 變更，完成連結回覆 `400 ACCOUNT_GOOGLE_LINK_FAILED`
- **THEN** `GET /api/v1/current-profile` 的 `data.pendingEmailChange` 仍是那一筆
