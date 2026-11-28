# Spec Delta

## MODIFIED Requirements

### Requirement: 已登入的人不會看到只給未登入的人的頁面

已有可通行登入狀態的人開啟 `/account/login`、`/account/google/callback` 或 `/account/register` 時，畫面 SHALL 以取代歷史紀錄的方式前往 `/dashboard/dashboard`，不顯示登入頁或註冊頁；開啟 `/account/register` 時不論這個部署有沒有設定寄信服務，表單與說明卡都 MUST NOT 出現。

來源：規格 01-01 §登入頁 第 9 條、§已確認決議 Q3；Scenario「已登入的人開登入頁直接進儀表板」；Issue #719 決定表 sa-5／7；規格 01-02 §使用角色、§邊界情況「沒有設定寄信服務時，已經登入的人開註冊頁」；Scenario「沒有設定寄信服務時已登入者開註冊頁前往儀表板」。

#### Scenario: 已登入的人開登入頁直接進儀表板

- **WHEN** 已登入的使用者直接開啟 `/account/login`
- **THEN** 網址變成 `/dashboard/dashboard`，畫面沒有出現登入卡，瀏覽器上一頁不會回到 `/account/login`

#### Scenario: 已登入的人開註冊頁直接進儀表板

- **WHEN** 這個部署有設定寄信服務，已登入的使用者直接開啟 `/account/register`
- **THEN** 網址變成 `/dashboard/dashboard`，畫面沒有出現註冊表單，瀏覽器上一頁不會回到 `/account/register`

#### Scenario: 沒有設定寄信服務時已登入者開註冊頁前往儀表板

- **WHEN** 這個部署沒有設定寄信服務，已登入的使用者直接開啟 `/account/register`
- **THEN** 網址變成 `/dashboard/dashboard`，畫面沒有出現「目前不開放自行註冊」說明卡

## ADDED Requirements

### Requirement: 驗證連結落地頁不經過守門

`/account/verify-email` SHALL 不屬於需要登入的路由，也不屬於只給未登入的人的路由：未登入與已登入的人開啟它都停在這一頁並照常處理連結，畫面 MUST NOT 因為已登入就前往儀表板，也 MUST NOT 因為未登入就前往登入頁。

來源：規格 01-02 §使用角色、§註冊成功 第 6 條、§已確認決議 Q15；Scenario「已登入者點驗證連結照常建立帳號」；`ui-design.md` §元件樹 › 守門。

#### Scenario: 已登入的人開驗證連結落地頁不被帶走

- **WHEN** 已登入的使用者開啟 `/account/verify-email#token=<一條還可用的權杖>`
- **THEN** 畫面停在 `/account/verify-email` 並送出 1 次 `POST /api/v1/registration-verifications`，送出前沒有被帶到 `/dashboard/dashboard`

#### Scenario: 未登入的人開驗證連結落地頁不被帶回登入頁

- **WHEN** 沒有任何 cookie 的訪客開啟 `/account/verify-email#token=<任意字串>`
- **THEN** 網址停在 `/account/verify-email`，沒有被帶到 `/account/login`
