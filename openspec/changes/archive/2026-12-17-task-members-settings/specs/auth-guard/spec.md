## MODIFIED Requirements

### Requirement: 已登入的人不會看到只給未登入的人的頁面

已有可通行登入狀態的人開啟 `/account/login`、`/account/register`、`/account/forgot-password` 或 `/account/reset-password` 時，畫面 SHALL 以取代歷史紀錄的方式前往 `/dashboard/dashboard`，不顯示登入頁、註冊頁、申請頁或設定密碼頁；開啟 `/account/register` 時不論這個部署有沒有設定寄信服務，表單與說明卡都 MUST NOT 出現。開啟 `/account/reset-password` 時，網址 fragment 的連結值 MUST NOT 被讀取、檢查或使用，那條連結仍然可用。開啟帶 `taskInvitation` 參數的 `/account/login` 時，畫面 SHALL 在前往 `/dashboard/dashboard` 之前以那個參數值送出一次接受邀請，不論結果或請求是否失敗都前往同一個落點，MUST NOT 顯示登入卡或任何邀請說明。

來源：規格 01-01 §登入頁 第 9 條、§已確認決議 Q3；Scenario「已登入的人開登入頁直接進儀表板」；Issue #719 決定表 sa-5／7；規格 01-02 §使用角色、§邊界情況「沒有設定寄信服務時，已經登入的人開註冊頁」；Scenario「沒有設定寄信服務時已登入者開註冊頁前往儀表板」；規格 01-03 §使用角色 說明（比照 01-01 Q3）；reset-password clarification D10；`/account/google/callback` 移出這一組，見「Google 回程頁不經過守門」（profile-settings `ui-design.md` §待決問題 2、`system-design.md` T1）；規格 03-03 §成員管理 第 11、29 條、Scenario 03-03-S171、S347；本 change clarification Q6。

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

#### Scenario: 已登入的受邀者點連結就變啟用

- **WHEN** 已登入的使用者開啟 `/account/login?taskInvitation=abc123`
- **THEN** 送出了一次 body 為 `{ "token": "abc123" }` 的接受邀請，之後網址是 `/dashboard/dashboard`，畫面從頭到尾沒有出現登入卡，瀏覽器上一頁不會回到 `/account/login`

#### Scenario: 接受邀請失敗也照原落點

- **WHEN** 已登入的使用者開啟 `/account/login?taskInvitation=abc123`，接受邀請回 `500`
- **THEN** 網址是 `/dashboard/dashboard`，畫面沒有錯誤或邀請說明，使用者仍是登入狀態
