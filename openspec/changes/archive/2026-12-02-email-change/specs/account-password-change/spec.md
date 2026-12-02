# Spec Delta

## MODIFIED Requirements

### Requirement: 同一段登入狀態輸錯現有密碼十次後暫停三十分鐘

同一段登入狀態在改密碼、開始連結 Google 與送出新 Email 三處合計輸錯現有密碼 10 次後的 30 分鐘內，這一段登入狀態的 `PUT /api/v1/current-password` SHALL 回 `429 ACCOUNT_REAUTH_LIMITED`，即使現有密碼正確也不換密碼；回應 MUST NOT 帶 `Retry-After`、次數或剩餘時間。畫面在現有密碼欄下顯示「嘗試次數過多，請 30 分鐘後再試」，已填的內容保留。

來源：規格 01-04 §密碼設定 第 11 條、§換 Email 第 13 條、§卡控機制、Q15、Q38、Q45；Scenario「現有密碼合計輸錯十次被擋下」（01-04-S97）、「英文介面被擋下」（S103）；`api-contract.md` §共用約定。S98 見 `google-account-link`，S115 見 `account-email-change`。

#### Scenario: 現有密碼合計輸錯十次被擋下

- **WHEN** 有本地密碼的使用者在同一段登入狀態以錯的現有密碼送出 `PUT /api/v1/current-password` 6 次、以錯的現有密碼送出 `POST /api/v1/google-link-authorizations` 4 次（10 次都回覆 `400 ACCOUNT_CURRENT_PASSWORD_INVALID`），接著在密碼設定區塊填正確的現有密碼與合規則且一致的新密碼，點「修改密碼」
- **THEN** `PUT /api/v1/current-password` 回覆 `429`，`code` 為 `"ACCOUNT_REAUTH_LIMITED"`，回應沒有 `Retry-After` 標頭，`data` 為 `null`
- **AND** 現有密碼欄下以 `role="alert"` 顯示「嘗試次數過多，請 30 分鐘後再試」，三個密碼欄仍是剛填的值，網址仍是 `/account/profile`
- **AND** 之後以原本的密碼送出 `POST /api/v1/sessions` 回覆 `201`，密碼沒有換掉

#### Scenario: 英文介面被擋下

- **WHEN** 介面語言為英文，同一段登入狀態因現有密碼輸錯 10 次被擋下，使用者在密碼設定區塊送出改密碼，`PUT /api/v1/current-password` 回覆 `429 ACCOUNT_REAUTH_LIMITED`
- **THEN** 現有密碼欄下顯示 `Too many attempts. Try again in 30 minutes.`

#### Scenario: 換 Email 輸錯的次數也讓改密碼被擋

- **WHEN** 同一段登入狀態以錯的現有密碼送出 `POST /api/v1/email-changes` 10 次，接著以正確的現有密碼與合規則的新密碼送出 `PUT /api/v1/current-password`
- **THEN** 系統回覆 `429 ACCOUNT_REAUTH_LIMITED`，密碼沒有換掉

## ADDED Requirements

### Requirement: 改密碼與補設密碼取消待驗證的 Email 變更

在個人設定改密碼或第一次補設密碼成功時，系統 SHALL 在同一件事裡取消這個帳號待驗證的 Email 變更；之後點那封驗證信的連結 MUST 顯示連結無法使用的面板、Email 沒有換掉。改密碼失敗時，待驗證的變更 MUST 維持可用。

來源：規格 01-04 §換 Email 第 16 條、§卡控機制「有待驗證的 Email 變更時，使用者改密碼、第一次設密碼……成功」、Q48；Scenario 01-04-S123、S124；`api-contract.md` §updateCurrentPassword（修改行為）。

#### Scenario: 改密碼取消待驗證的換 Email

- **WHEN** 使用者有一筆待驗證的 Email 變更，之後在這一頁改密碼成功（`PUT /api/v1/current-password` 回覆 `204`），再點開那封驗證信的連結
- **THEN** `POST /api/v1/email-change-verifications` 回覆 `400 ACCOUNT_LINK_UNUSABLE`，顯示連結無法使用的面板，Email 沒有換掉

#### Scenario: 第一次設密碼取消待驗證的換 Email

- **WHEN** 帳號已連結 Google、還沒有密碼，有一筆待驗證的 Email 變更，之後在這一頁設好密碼，再點開那封驗證信的連結
- **THEN** 顯示連結無法使用的面板，Email 沒有換掉

#### Scenario: 改密碼失敗時待驗證的變更還在

- **WHEN** 使用者有一筆待驗證的 Email 變更，以錯的現有密碼送出 `PUT /api/v1/current-password` 回覆 `400`
- **THEN** `GET /api/v1/current-profile` 的 `data.pendingEmailChange` 仍是那一筆，點開那封驗證信的連結照常換成新的 Email
