# Spec Delta

## ADDED Requirements

### Requirement: 系統管理員停用帳號後所有裝置立刻失效

系統管理員停用一個帳號時，系統 SHALL 在同一件事裡讓這個帳號每一段未失效的登入狀態失效；被停用的人每一台裝置的下一次操作 MUST 回 `401 AUTH_REQUIRED`，延續、以密碼重新登入與以 Google 帳號登入都 MUST NOT 成功。這種失效 MUST NOT 記成登出：每一段的登出時間都為空。

來源：規格 01-05 §帳號被停用或重新啟用 第 1–3、5 條、§登出紀錄只記真正的登出 第 2 條；Scenario 01-05-S11「停用帳號讓所有裝置立刻失效」、01-05-S38「安全撤銷不記成登出」；規格 06-01 §停用與啟用。

#### Scenario: 停用帳號讓所有裝置立刻失效

- **WHEN** 帳號 B 在兩台裝置都登入著，系統管理員以 `PUT /api/v1/users/{userId}/account-status` 送出 `{"status": "inactive"}` 停用 B 並得到 `200`
- **THEN** 兩台裝置下一次送出的請求都回覆 `401`，`code` 為 `"AUTH_REQUIRED"`
- **AND** 兩台以 refresh cookie 延續都不成功；B 以正確的 Email 與密碼登入、以 Google 帳號登入都不成功

#### Scenario: 安全撤銷不記成登出

- **WHEN** 帳號 B 的一段登入狀態因為 B 被系統管理員停用而失效，查看這段登入狀態的紀錄
- **THEN** 這段登入狀態被標成已失效，登出時間為空

### Requirement: 系統管理員改 Email 後所有裝置重新登入

系統管理員改掉一個帳號的 Email 時，系統 SHALL 在同一件事裡讓這個帳號每一段未失效的登入狀態失效，被改的人每一台裝置的下一次操作 MUST 回 `401 AUTH_REQUIRED` 並回到登入頁；這種失效 MUST NOT 記成登出。只改姓名或系統角色 MUST NOT 讓登入狀態失效。

來源：規格 01-05 §四種改動讓所有裝置重新登入 第 1、2、4 條；Scenario 01-05-S18「管理員改了 Email 後所有裝置重新登入」；規格 06-01 §編輯帳號、Scenario 06-01-S31。

#### Scenario: 管理員改了 Email 後所有裝置重新登入

- **WHEN** 帳號 B 在兩台裝置都登入著，系統管理員以 `PUT /api/v1/users/{userId}` 把 B 的 Email 改成另一個未使用的 Email 並得到 `200`
- **THEN** 兩台裝置下一次送出的請求都回覆 `401 AUTH_REQUIRED`，畫面都回到 `/account/login`
- **AND** 這兩段登入狀態被標成已失效，登出時間都為空

#### Scenario: 只改姓名或系統角色不讓登入狀態失效

- **WHEN** 帳號 B 正在登入中，系統管理員只改 B 的姓名，或只把 B 的系統角色由 `user` 改為 `super_admin`
- **THEN** B 下一次送出的請求不回覆 `401`，B 的登入狀態沒有被標成失效
