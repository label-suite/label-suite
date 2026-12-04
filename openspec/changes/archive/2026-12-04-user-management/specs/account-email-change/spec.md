# Spec Delta

## MODIFIED Requirements

### Requirement: 驗證連結不能用時顯示不分原因的失效面板

連結查不到、過期、被蓋掉、被取消、已用過、帳號已停用或已匿名化，或新 Email 已被別的帳號用掉時，系統 SHALL 一律回 `400 ACCOUNT_LINK_UNUSABLE`、什麼都不改；落地頁卡片標題「變更電子郵件」、副標「連結無效」，面板顯示「連結無法使用，請重新申請」，不說原因。面板按鈕依這個瀏覽器有沒有登入：已登入「回個人設定」前往 `/account/profile`，未登入「前往登入」前往 `/account/login`。

來源：規格 01-04 §換 Email 第 9、12 條與條下註、§卡控機制、§邊界情況「點開失效的驗證連結時」、Q19、Q24、Q30、Q34、Q44；規格 01-03 §連結無法使用 第 2–4 條；Scenario 01-04-S33–S36、S73、S78、S79、S89、S110、S135；G-58。

#### Scenario: 驗證連結過期

- **WHEN** 驗證連結已超過 30 分鐘，使用者點開它
- **THEN** `POST /api/v1/email-change-verifications` 回覆 `400`，`code` 為 `"ACCOUNT_LINK_UNUSABLE"`，面板顯示「連結無法使用，請重新申請」，Email 沒有換掉

#### Scenario: 失效連結不分原因同一句

- **WHEN** 兩條驗證連結分別是過期與被新請求蓋掉，使用者各自點開
- **THEN** 兩者的回應 `code` 與 `message` 相同，畫面都只顯示「連結無法使用，請重新申請」，沒有任何字句說明原因

#### Scenario: 已登入時失效連結的按鈕

- **WHEN** 已登入的使用者點開失效的驗證連結，再點面板上的按鈕
- **THEN** 按鈕是「回個人設定」，點了前往 `/account/profile`，之後 `GET /api/v1/current-session` 仍回覆 `200`

#### Scenario: 未登入時失效連結的按鈕

- **WHEN** 沒有登入的人點開失效的驗證連結，再點面板上的按鈕
- **THEN** 按鈕是「前往登入」，點了前往 `/account/login`

#### Scenario: 英文介面的失效面板按鈕

- **WHEN** 介面為英文，分別在已登入與未登入時點開失效的驗證連結
- **THEN** 已登入時按鈕是 `Back to profile`，未登入時是 `Go to sign in`

#### Scenario: 換 Email 驗證連結落地頁的標題

- **WHEN** 介面為繁體中文，使用者點開已經不能用的換 Email 驗證連結
- **THEN** 卡片標題是「變更電子郵件」，副標是「連結無效」；切到英文後分別是 `Change Email` 與 `Invalid link`

#### Scenario: 點連結時新 Email 已被別的帳號使用

- **WHEN** 送出換 Email 之後，那個新 Email 被別的帳號用掉，使用者點開還沒過期的驗證連結
- **THEN** 回覆 `400 ACCOUNT_LINK_UNUSABLE`，顯示「連結無法使用，請重新申請」的面板，Email 沒有換掉

#### Scenario: 點連結時帳號已停用或已匿名化

- **WHEN** 有一筆待驗證的變更，之後帳號分別被設為停用、被設為已匿名化，各自點開還沒過期的驗證連結
- **THEN** 兩種情況都回覆 `400 ACCOUNT_LINK_UNUSABLE`，顯示「連結無法使用，請重新申請」，Email 沒有換掉

#### Scenario: 兩個帳號換成同一個 Email 時先點的換成

- **WHEN** 帳號甲與帳號乙都送出 `new@example.com`，帳號甲已點連結換成，帳號乙點開自己的驗證連結
- **THEN** 回覆 `400 ACCOUNT_LINK_UNUSABLE`，顯示連結無法使用的面板，帳號乙的 Email 沒有換掉

#### Scenario: 系統管理員改 Email 後待驗證的連結失效

- **WHEN** 使用者有一筆待驗證的變更（新 Email 為 `new@example.com`），系統管理員在使用者管理頁把他的 Email 改成 `admin-set@example.com` 並儲存成功，使用者點開那封驗證信的連結
- **THEN** 回覆 `400 ACCOUNT_LINK_UNUSABLE`，顯示連結無法使用的面板，帳號 Email 仍是 `admin-set@example.com`
- **AND** 使用者以 `admin-set@example.com` 重新登入後，個人設定的 Email 列下方沒有待驗證的提示

#### Scenario: 網址沒有連結值

- **WHEN** 開啟 `/account/verify-email-change`（沒有 fragment）
- **THEN** 不送出任何驗證請求，顯示副標「連結無效」與失效面板

## ADDED Requirements

### Requirement: 系統管理員停用帳號時取消待驗證的 Email 變更

系統管理員停用一個帳號時，系統 SHALL 在同一件事裡取消這個帳號待驗證的 Email 變更；之後重新啟用這個帳號，那筆變更 MUST NOT 恢復，它的驗證連結 MUST 回 `400 ACCOUNT_LINK_UNUSABLE`，Email 不變。

來源：規格 01-04 §換 Email 第 12 條、§已確認決議 Q34；規格 06-01 §停用與啟用。

#### Scenario: 停用後重新啟用待驗證的連結仍失效

- **WHEN** 使用者有一筆待驗證的變更（新 Email 為 `new@example.com`），系統管理員停用他再重新啟用，使用者點開那封驗證信的連結
- **THEN** 回覆 `400 ACCOUNT_LINK_UNUSABLE`，顯示連結無法使用的面板，帳號 Email 仍是停用前的那一個
- **AND** 使用者重新登入後，個人設定的 Email 列下方沒有待驗證的提示，也可以再送出一個新的 Email 變更
