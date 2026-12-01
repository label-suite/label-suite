# Spec Delta

## ADDED Requirements

### Requirement: Google 登入自動連結時取消待驗證的 Email 變更

Google 登入走自動連結（Email 相同、還沒連結 Google 的既有帳號第一次用 Google 登入並被連上）成功時，系統 SHALL 在同一件事裡取消那個帳號待驗證的 Email 變更；之後點那封換 Email 驗證信的連結 MUST 顯示連結無法使用的面板。已連結 Google 的帳號一般登入 MUST NOT 動到它的待驗證變更。

來源：規格 01-04 §換 Email 第 16 條（連結 Google 成功取消待驗證的變更）、Q48；email-change `system-design.md` T3、`api-contract.md` §給 01-01 的移交。本 requirement 不對應規格 01-01 的驗收標準列，以後端整合測試覆蓋。

#### Scenario: Google 自動連結取消待驗證的換 Email

- **WHEN** 有本地密碼、還沒連結 Google 的帳號有一筆待驗證的 Email 變更，同一個 Email 的 Google 帳號（Email 已驗證）完成登入而自動連結
- **THEN** `POST /api/v1/google-sessions` 回覆 `201`，之後點那封換 Email 驗證信的連結回覆 `400 ACCOUNT_LINK_UNUSABLE`，Email 沒有換掉

#### Scenario: 已連結 Google 的一般登入不取消待驗證變更

- **WHEN** 已連結 Google 的帳號有一筆待驗證的 Email 變更，以那個 Google 帳號完成登入
- **THEN** `POST /api/v1/google-sessions` 回覆 `201`，之後 `GET /api/v1/current-profile` 的 `data.pendingEmailChange` 仍是那一筆
