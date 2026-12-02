# Spec Delta

## ADDED Requirements

### Requirement: 換 Email 驗證連結落地頁不經過守門

`/account/verify-email-change` SHALL 不屬於需要登入的路由，也不屬於只給未登入的人的路由：未登入與已登入（任何帳號）的人開啟它都停在這一頁並照常處理連結，畫面 MUST NOT 因為已登入就前往儀表板，也 MUST NOT 因為未登入就前往登入頁。

來源：規格 01-04 §換 Email 第 8、9 條、Q24、Q50；Scenario 01-04-S35、S36、S132；email-change `ui-design.md` §頁面與路由。

#### Scenario: 已登入的人開換 Email 驗證連結落地頁不被帶走

- **WHEN** 已登入的使用者開啟 `/account/verify-email-change#token=<一條還可用的權杖>`
- **THEN** 畫面停在 `/account/verify-email-change` 並送出 1 次 `POST /api/v1/email-change-verifications`，送出前沒有被帶到 `/dashboard/dashboard`

#### Scenario: 未登入的人開換 Email 驗證連結落地頁不被帶回登入頁

- **WHEN** 沒有任何 cookie 的訪客開啟 `/account/verify-email-change#token=<任意字串>`
- **THEN** 網址停在 `/account/verify-email-change`，送出前沒有被帶到 `/account/login`
