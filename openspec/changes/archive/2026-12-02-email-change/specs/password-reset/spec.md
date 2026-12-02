# Spec Delta

## ADDED Requirements

### Requirement: 換 Email 讓還沒用過的一次性連結失效

換 Email 驗證成功時，這個帳號所有還沒用過的一次性連結（重設密碼、設定密碼的連結）SHALL 在同一件事裡全部失效；之後點開它們 MUST 顯示「連結無法使用，請重新申請」。換 Email 沒有成功時這些連結 MUST 維持可用。

來源：規格 01-03 §連結無法使用 第 5 條、§已確認決議 Q2、Q7；規格 01-04 §換 Email 第 6 條、§卡控機制「在這一頁改密碼成功、第一次設密碼成功，或換 Email 成功」、Q33；Scenario 01-04-S87。

#### Scenario: 換 Email 讓沒用過的一次性連結失效

- **WHEN** 使用者申請了重設密碼信還沒用，之後用驗證連結換好 Email，再點開那封重設密碼信的連結
- **THEN** `POST /api/v1/password-link-checks` 回覆 `400 ACCOUNT_LINK_UNUSABLE`，設定密碼頁顯示「連結無法使用，請重新申請」

#### Scenario: 換 Email 沒有成功時重設連結仍可用

- **WHEN** 使用者有一條還沒用的重設連結，點了一條已過期的換 Email 驗證連結（回覆 `400`），再開啟那條重設連結
- **THEN** `POST /api/v1/password-link-checks` 回覆 `200`，`data` 為 `{"purpose": "reset"}`

### Requirement: 用一次性連結設定密碼成功取消待驗證的 Email 變更

用重設連結或受邀者連結設定密碼成功時，系統 SHALL 在同一件事裡取消這個帳號待驗證的 Email 變更；之後點那封換 Email 驗證信的連結 MUST 顯示連結無法使用的面板、Email 沒有換掉。設定失敗時待驗證的變更 MUST 維持可用。

來源：規格 01-03 §設定新密碼 第 16 條、§卡控機制、§邊界情況「重設之前在個人設定送出了新 Email、還沒驗證」；規格 01-04 Q48；Scenario 01-03-S54；`api-contract.md` §createPasswordLinkRedemption（修改行為）。

#### Scenario: 重設密碼取消待驗證的換 Email

- **WHEN** 使用者有一筆待驗證的 Email 變更，之後用重設密碼信的連結設定成功（`POST /api/v1/password-link-redemptions` 回覆 `200`），再點開那封換 Email 驗證信的連結
- **THEN** `POST /api/v1/email-change-verifications` 回覆 `400 ACCOUNT_LINK_UNUSABLE`，顯示連結無法使用的面板，Email 沒有換掉

#### Scenario: 設定密碼失敗時待驗證的變更還在

- **WHEN** 使用者有一筆待驗證的 Email 變更，以過期的重設連結送出 `POST /api/v1/password-link-redemptions` 回覆 `400`
- **THEN** 那封換 Email 驗證信的連結點開後照常換成新的 Email
