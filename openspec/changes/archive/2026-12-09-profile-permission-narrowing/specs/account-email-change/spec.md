# Spec Delta

## ADDED Requirements

### Requirement: 編輯權限關掉時待驗證的變更保留，那一格重新打開後連結照常可用

點換 Email 驗證連結時看的 SHALL 是這筆待驗證變更所屬帳號的系統角色，與點連結的人有沒有登入、登入的是哪個帳號無關。因為那一格關掉而被擋下時，系統 MUST NOT 取消或改動那筆變更與它的連結；那一格重新打開後，還沒過期的同一條連結 SHALL 照常換成新 Email。

來源：規格 01-04 §權限設定收窄這一頁時 第 11、13 條、§邊界情況「「編輯個人資料與密碼」被關掉之後又打開」、Q65；`clarification.md` 待決 5；Scenario 01-04-S201。

#### Scenario: 編輯權限重新打開後驗證連結照常可用

- **WHEN** 這個帳號有一筆沒過期、新 Email 為 `new@example.com` 的待驗證變更；`account.profile.edit` 被關掉時使用者點過那條連結一次（回覆 `400 ACCOUNT_LINK_UNUSABLE`），之後那一格又被打開，他再點同一條連結
- **THEN** `POST /api/v1/email-change-verifications` 回覆 `204`，帳號的 Email 換成 `new@example.com`，所有裝置的登入狀態全部失效

#### Scenario: 看的是變更所屬帳號而不是點連結的人

- **WHEN** 系統角色為 `user` 的帳號甲有一筆沒過期的待驗證變更，權限設定關掉 `user` 的 `account.profile.edit`（`super_admin` 那一格開著）；分別在沒有登入的瀏覽器，以及登入著系統管理員帳號乙的瀏覽器，點開帳號甲的驗證連結
- **THEN** 兩次都回覆 `400 ACCOUNT_LINK_UNUSABLE`，帳號甲的 Email 沒有換掉
- **AND** 帳號乙的登入狀態不受影響，`GET /api/v1/current-session` 仍回覆 `200`

## MODIFIED Requirements

### Requirement: Email 列顯示待驗證的變更

這個帳號還有沒過期的待驗證變更時，個人設定頁的 Email 列下方 SHALL 顯示「已寄送驗證信至 {新 Email}，請前往信箱完成驗證。驗證前登入用的仍是目前的 Email。」與「重新寄送驗證信」，重新整理、換一台裝置開也一樣；新 Email 完整顯示，目前的 Email 仍遮蔽。變更過期、被取消或已用掉時 MUST NOT 顯示這段提示。「編輯個人資料與密碼」被關掉（`canEdit` 為 `false`）時也 MUST NOT 顯示，但那筆變更保留；那一格重新打開、變更還沒過期時，提示 SHALL 重新出現。

來源：規格 01-04 §換 Email 第 14、16 條、§邊界情況「有待驗證的 Email 變更時重新整理」「待驗證的 Email 變更過了 30 分鐘」、Q46、Q48；規格 01-04 §權限設定收窄這一頁時 第 11 條、§邊界情況「「編輯個人資料與密碼」被關掉之後又打開」、Q65；Scenario 01-04-S117、S118、S119、S126、S200。

#### Scenario: 待驗證的變更顯示在 Email 列下方

- **WHEN** 目前 Email 為 `ms.chen@gmail.com` 的帳號有一筆 10 分鐘前送出、新 Email 為 `new@example.com` 的待驗證變更，使用者重新整理個人設定頁
- **THEN** Email 列顯示 `ms.***@gmail.com`，下方顯示「已寄送驗證信至 new@example.com，請前往信箱完成驗證。驗證前登入用的仍是目前的 Email。」與可點的「重新寄送驗證信」

#### Scenario: 英文介面的待驗證提示

- **WHEN** 介面為英文，帳號有一筆新 Email 為 `new@example.com` 的待驗證變更，使用者開啟個人設定頁
- **THEN** Email 列下方顯示 `A verification email was sent to new@example.com. Verify it to finish; until then you still sign in with your current email.`

#### Scenario: 待驗證的變更過期後不再顯示

- **WHEN** 待驗證的變更已超過 30 分鐘，使用者開啟個人設定頁
- **THEN** `GET /api/v1/current-profile` 的 `data.pendingEmailChange` 為 `null`，Email 列下方沒有待驗證的提示與「重新寄送驗證信」

#### Scenario: 取消後不再顯示待驗證提示

- **WHEN** 使用者有一筆待驗證的變更，之後在這一頁改密碼成功
- **THEN** 不重新整理，Email 列下方不再顯示待驗證的提示與「重新寄送驗證信」

#### Scenario: 編輯權限關掉時不顯示待驗證提示

- **WHEN** 這個帳號有一筆 10 分鐘前送出、新 Email 為 `new@example.com` 的待驗證變更，之後 `account.profile.edit` 被關掉，使用者開啟個人設定頁
- **THEN** Email 那一列下方沒有待驗證的提示，也沒有「重新寄送驗證信」；頁面上找不到 `new@example.com`
- **AND** `GET /api/v1/current-profile` 的 `data.pendingEmailChange.email` 仍是 `"new@example.com"`，`data.canEdit` 為 `false`

#### Scenario: 編輯權限恢復後待驗證提示重新出現

- **WHEN** 上一個 Scenario 之後 `account.profile.edit` 又被打開，那筆變更還沒過期，使用者重新開啟個人設定頁
- **THEN** Email 那一列下方重新顯示「已寄送驗證信至 new@example.com，請前往信箱完成驗證。驗證前登入用的仍是目前的 Email。」與「重新寄送驗證信」

### Requirement: 沒有設定寄信服務時不開放自行換 Email

這個部署沒有設定寄信服務時，Email 列的「變更」SHALL 不可點（仍可用 Tab 聚焦），列下方顯示「這個 Label Suite 還沒有設定寄信服務，無法寄出驗證信，所以暫時不能自行變更 Email。需要變更的話，請聯絡系統管理員。」；「編輯個人資料與密碼」被關掉時 Email 列只顯示目前的值，沒有「變更」也沒有這一行說明。`POST /api/v1/email-changes` 與 `POST /api/v1/email-change-resends` SHALL 回 `409 ACCOUNT_EMAIL_CHANGE_UNAVAILABLE`，不建立或改動變更、不寄信、不計次數。已寄出的驗證連結 MUST 照常可用。

來源：規格 01-04 §換 Email 第 10 條與條下註、§卡控機制、§邊界情況「已有待驗證的 Email 變更，之後這個部署的寄信服務被拿掉」、Q21、Q22、Q31、Q43；規格 01-04 §權限設定收窄這一頁時 第 8 條、Q66；Scenario 01-04-S26、S27、S28、S82、S111、S203 的 Email 列部分。

#### Scenario: 沒有設定寄信服務時變更不可點

- **WHEN** 這個部署沒有設定寄信服務，使用者在個人設定頁點 Email 列的「變更」
- **THEN** `GET /api/v1/current-profile` 的 `data.emailChangeAvailable` 為 `false`；「變更」帶 `aria-disabled="true"`，點了沒有切換成輸入狀態
- **AND** Email 列下方顯示「這個 Label Suite 還沒有設定寄信服務，無法寄出驗證信，所以暫時不能自行變更 Email。需要變更的話，請聯絡系統管理員。」

#### Scenario: 沒有設定寄信服務時繞過畫面送出

- **WHEN** 這個部署沒有設定寄信服務，呼叫端繞過畫面送出 body 為合法新 Email 的 `POST /api/v1/email-changes`
- **THEN** 系統回覆 `409`，`code` 為 `"ACCOUNT_EMAIL_CHANGE_UNAVAILABLE"`，沒有建立待驗證請求，沒有寄信

#### Scenario: 寄信服務拿掉後已寄出的連結照常可用

- **WHEN** 使用者已有一筆待驗證的變更，之後這個部署的寄信服務被拿掉，使用者點開還沒過期的驗證連結
- **THEN** Email 換成新的，這個帳號所有裝置的登入狀態全部失效

#### Scenario: 沒有設定寄信服務時不能重新寄送

- **WHEN** 有一筆待驗證的變更，之後寄信服務被拿掉，使用者開啟個人設定頁並嘗試重新寄送
- **THEN** Email 列下方仍顯示待驗證的提示，但沒有「重新寄送驗證信」；繞過畫面送出 `POST /api/v1/email-change-resends` 回覆 `409 ACCOUNT_EMAIL_CHANGE_UNAVAILABLE`，沒有寄信
- **AND** 先前寄出的連結點開後照常換成新的 Email

#### Scenario: 開著頁面時寄信服務被拿掉

- **WHEN** 使用者開著個人設定頁的輸入狀態，之後寄信服務被拿掉，使用者送出合法的新 Email 而收到 `409 ACCOUNT_EMAIL_CHANGE_UNAVAILABLE`
- **THEN** 畫面回到一般狀態，Email 列下方改顯示沒有設定寄信服務的那一行說明，「變更」不可點，沒有其他新增的說明

#### Scenario: 鎖住時不顯示沒有寄信服務的說明

- **WHEN** 這個部署沒有設定寄信服務，`account.profile.edit` 被關掉，使用者開啟個人設定頁
- **THEN** Email 列只以文字顯示遮蔽過的目前 Email，沒有「變更」，列下方沒有「這個 Label Suite 還沒有設定寄信服務…」那一行說明

### Requirement: 驗證連結不能用時顯示不分原因的失效面板

連結查不到、過期、被蓋掉、被取消、已用過、帳號已停用或已匿名化，新 Email 已被別的帳號用掉，或點連結當下這筆變更所屬帳號的系統角色在「編輯個人資料與密碼」那一格關掉時，系統 SHALL 一律回 `400 ACCOUNT_LINK_UNUSABLE`、什麼都不改；落地頁卡片標題「變更電子郵件」、副標「連結無效」，面板顯示「連結無法使用，請重新申請」，不說原因。面板按鈕依這個瀏覽器有沒有登入：已登入「回個人設定」前往 `/account/profile`，未登入「前往登入」前往 `/account/login`。

來源：規格 01-04 §換 Email 第 9、12 條與條下註、§卡控機制、§邊界情況「點開失效的驗證連結時」、Q19、Q24、Q30、Q34、Q44；規格 01-03 §連結無法使用 第 2–4 條；規格 01-04 §權限設定收窄這一頁時 第 11 條、§卡控機制「點換 Email 的驗證連結時，權限設定已關掉…」、Q65；Scenario 01-04-S33–S36、S73、S78、S79、S89、S110、S135、S199；G-58。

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

#### Scenario: 編輯權限關掉時驗證連結被擋

- **WHEN** 這個帳號有一筆沒過期的待驗證 Email 變更，之後權限設定關掉它系統角色的 `account.profile.edit`，使用者點開那封驗證信的連結
- **THEN** `POST /api/v1/email-change-verifications` 回覆 `400`，`code` 為 `"ACCOUNT_LINK_UNUSABLE"`，`code` 與 `message` 都和連結過期時相同
- **AND** 落地頁顯示「連結無法使用，請重新申請」的面板，沒有任何字句說明原因；帳號的 Email 沒有換掉，所有裝置的登入狀態都不變

### Requirement: 換 Email 不碰任務資料

換 Email 的三個端點、`pendingEmailChange` 欄位與驗證信 SHALL 只處理呼叫者（或連結所屬帳號）的 Email、連結與登入狀態；回應與信件 MUST NOT 含任何任務、資料集、標記、標準答案或測試集辨識資訊，連結權杖、雜湊與到期時間 MUST NOT 出現在任何回應。

來源：AGENTS.md Hard Rule 6；`api-contract.md` §共用約定 測試集答案隔離、各端點的欄位遮蔽。

#### Scenario: 標記員換 Email 的回應不含任務與權杖資料

- **WHEN** 身為某任務標記員的平台成員送出新 Email 成功，再送出 `GET /api/v1/current-profile`
- **THEN** 兩個回應的 `data` 鍵集合分別恰好是 `{email, resendAvailableInSeconds}` 與個人資料的十個鍵，序列化後不含連結權杖、`token`、`tokenHash`、`expiresAt` 或任何任務、標準答案欄位
