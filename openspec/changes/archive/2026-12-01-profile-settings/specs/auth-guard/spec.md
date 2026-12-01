# Spec Delta

## MODIFIED Requirements

### Requirement: 已登入的人不會看到只給未登入的人的頁面

已有可通行登入狀態的人開啟 `/account/login`、`/account/register`、`/account/forgot-password` 或 `/account/reset-password` 時，畫面 SHALL 以取代歷史紀錄的方式前往 `/dashboard/dashboard`，不顯示登入頁、註冊頁、申請頁或設定密碼頁；開啟 `/account/register` 時不論這個部署有沒有設定寄信服務，表單與說明卡都 MUST NOT 出現。開啟 `/account/reset-password` 時，網址 fragment 的連結值 MUST NOT 被讀取、檢查或使用，那條連結仍然可用。

來源：規格 01-01 §登入頁 第 9 條、§已確認決議 Q3；Scenario「已登入的人開登入頁直接進儀表板」；Issue #719 決定表 sa-5／7；規格 01-02 §使用角色、§邊界情況「沒有設定寄信服務時，已經登入的人開註冊頁」；Scenario「沒有設定寄信服務時已登入者開註冊頁前往儀表板」；規格 01-03 §使用角色 說明（比照 01-01 Q3）；reset-password clarification D10；`/account/google/callback` 移出這一組，見「Google 回程頁不經過守門」（profile-settings `ui-design.md` §待決問題 2、`system-design.md` T1）。

#### Scenario: 已登入的人開登入頁直接進儀表板

- **WHEN** 已登入的使用者直接開啟 `/account/login`
- **THEN** 網址變成 `/dashboard/dashboard`，畫面沒有出現登入卡，瀏覽器上一頁不會回到 `/account/login`

#### Scenario: 已登入的人開註冊頁直接進儀表板

- **WHEN** 這個部署有設定寄信服務，已登入的使用者直接開啟 `/account/register`
- **THEN** 網址變成 `/dashboard/dashboard`，畫面沒有出現註冊表單，瀏覽器上一頁不會回到 `/account/register`

#### Scenario: 沒有設定寄信服務時已登入者開註冊頁前往儀表板

- **WHEN** 這個部署沒有設定寄信服務，已登入的使用者直接開啟 `/account/register`
- **THEN** 網址變成 `/dashboard/dashboard`，畫面沒有出現「目前不開放自行註冊」說明卡

#### Scenario: 已登入的人開申請頁直接進儀表板

- **WHEN** 已登入的使用者直接開啟 `/account/forgot-password`
- **THEN** 網址變成 `/dashboard/dashboard`，畫面沒有出現 Email 欄，瀏覽器上一頁不會回到 `/account/forgot-password`

#### Scenario: 已登入的人點開重設連結時連結不被使用

- **WHEN** 已登入的使用者開啟 `/account/reset-password#token=<一條還可用的重設連結權杖>`
- **THEN** 網址變成 `/dashboard/dashboard`，沒有送出 `POST /api/v1/password-link-checks` 或 `POST /api/v1/password-link-redemptions`
- **AND** 登出後以同一個網址開啟，檢查回覆 `200`，畫面顯示兩個密碼欄

## ADDED Requirements

### Requirement: Google 回程頁不經過守門

`/account/google/callback` SHALL 不屬於需要登入的路由，也不屬於只給未登入的人的路由；頁面依網址 `state` 是否以 `link.` 開頭分流：以 `link.` 開頭時走連結 Google 的完成或取消，否則走 Google 登入。登入用途時，已登入的人 SHALL 以取代歷史紀錄的方式前往 `/dashboard/dashboard`，MUST NOT 送出完成 Google 登入的請求。處理中畫面不顯示任何帳號資訊。

來源：規格 01-04 §連結 Google 帳號 第 3、7 條；規格 01-01 §登入頁 第 9 條、§已確認決議 Q3；profile-settings `ui-design.md` §頁面與路由、§畫面狀態 Google 回程、§待決問題 2；`api-contract.md` §createGoogleLinkAuthorization 回程頁的分流；`system-design.md` T1。

#### Scenario: 已登入的人帶連結用途回到回程頁不被帶走

- **WHEN** 已登入的使用者開啟 `/account/google/callback?code=<授權碼>&state=link.<隨機值>`
- **THEN** 送出 1 次 `POST /api/v1/google-links`，送出前網址沒有變成 `/dashboard/dashboard`，沒有送出 `POST /api/v1/google-sessions`

#### Scenario: 已登入的人帶登入用途回到回程頁前往儀表板

- **WHEN** 已登入的使用者開啟 `/account/google/callback?code=<授權碼>&state=<不以 link. 開頭的值>`
- **THEN** 網址變成 `/dashboard/dashboard`，沒有送出 `POST /api/v1/google-sessions` 或 `POST /api/v1/google-links`

#### Scenario: 未登入的人帶連結用途回到回程頁

- **WHEN** 沒有任何 cookie 的訪客開啟 `/account/google/callback?code=<授權碼>&state=link.<隨機值>`
- **THEN** `POST /api/v1/google-links` 回覆 `401 AUTH_REQUIRED`，延續也回覆 `401` 之後，網址變成 `/account/login`，沒有送出 `POST /api/v1/google-sessions`

#### Scenario: 未登入的人帶登入用途回到回程頁照常登入

- **WHEN** 沒有任何 cookie 的訪客開啟 `/account/google/callback?code=<授權碼>&state=<不以 link. 開頭的值>`，`POST /api/v1/google-sessions` 回覆 `201`
- **THEN** 只送出 1 次 `POST /api/v1/google-sessions`，畫面前往 `/dashboard/dashboard`
