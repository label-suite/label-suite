# account-email-change Specification

## Purpose

定義已登入者在個人設定換自己登入用 Email 的可觀察行為：先證明新信箱收得到信才換掉登入識別，包括輸入與現有密碼確認、已被使用的判定、次數上限、待驗證提示與重新寄送冷卻、沒有寄信服務時的呈現、驗證信、驗證連結落地頁與失效面板；只能動呼叫者自己的帳號。

## Requirements

### Requirement: 點「變更」進入輸入新 Email 的狀態

使用者點 Email 列的「變更」時，個人設定頁 SHALL 在同一個網址切換成「變更電子郵件」輸入狀態：「新電子郵件」欄、帳號有本地密碼時的「現有密碼」欄與說明、「返回個人設定」與「下一步」。「下一步」MUST 在新 Email 格式合法、且（有本地密碼時）現有密碼已填之後才可點。沒有本地密碼的帳號 MUST NOT 顯示現有密碼欄。

來源：規格 01-04 §換 Email 第 1、2、13 條、§卡控機制「新 Email 的格式不合法」「帳號沒有本地密碼，送出新 Email」、Q39、Q45；Scenario 01-04-S17、S18、S112、S113、S116。

#### Scenario: 進入換 Email 的狀態

- **WHEN** 有設定寄信服務、有本地密碼的使用者在 `/account/profile` 點 Email 列的「變更」
- **THEN** 網址仍是 `/account/profile`，畫面出現標題「變更電子郵件」、「新電子郵件」欄、「返回個人設定」與停用的「下一步」，焦點在「新電子郵件」欄
- **AND** 點「返回個人設定」回到一般狀態，焦點回到「變更」，沒有送出任何請求

#### Scenario: 格式不合法時下一步不能點

- **WHEN** 使用者在輸入狀態的新 Email 欄填 `amy.example.com`，現有密碼欄填了值
- **THEN** 「下一步」停用，點了沒有送出任何請求

#### Scenario: 換 Email 前要先輸入現有密碼

- **WHEN** 有本地密碼（`hasPassword` 為 `true`）的使用者點「變更」
- **THEN** 輸入狀態在「新電子郵件」之後有「現有密碼」欄，欄下說明「為了確認是你本人，變更前請輸入現有密碼」
- **AND** 新 Email 填 `new@example.com`、現有密碼留空時，「下一步」停用

#### Scenario: 英文介面的換 Email 現有密碼欄

- **WHEN** 介面語言為英文，有本地密碼的使用者點「變更」
- **THEN** 欄位標籤是 `Current password`，說明是 `To confirm it's you, enter your current password before changing it`

#### Scenario: 沒有本地密碼時換 Email 不問現有密碼

- **WHEN** 已連結 Google、沒有本地密碼（`hasPassword` 為 `false`）的使用者點「變更」
- **THEN** 輸入狀態只有「新電子郵件」欄，沒有「現有密碼」欄與其說明；新 Email 填合法值後「下一步」可點

### Requirement: 送出新 Email 後寄出驗證信

`POST /api/v1/email-changes` 通過檢查時 SHALL 建立這個帳號的待驗證變更、只寄一封驗證信到新 Email，回 `201`、`Location: /api/v1/current-profile`，`data` 恰好是 `{"email": <正規化後的完整新 Email>, "resendAvailableInSeconds": 60}`。畫面 SHALL 切到「驗證信已寄送」狀態，顯示「已寄送驗證信至」與新 Email。另一個帳號待驗證中的 Email、還沒完成註冊的 Email MUST NOT 算已被使用。

來源：規格 01-04 §換 Email 第 3 條、§邊界情況「新 Email 是另一個帳號待驗證中的新 Email」、Q46、Q51；Scenario 01-04-S19、S133、S134；`api-contract.md` §createEmailChange。

#### Scenario: 換 Email 寄出驗證信

- **WHEN** 目前 Email 為 `amy@example.com`、有本地密碼的使用者在輸入狀態填新 Email `New@Example.com` 與正確的現有密碼，點「下一步」
- **THEN** `POST /api/v1/email-changes` 回覆 `201`，`Location` 為 `/api/v1/current-profile`，`data` 恰好是 `{"email": "new@example.com", "resendAvailableInSeconds": 60}`
- **AND** 只有一封驗證信交出，收件者是 `new@example.com`
- **AND** 畫面切到「驗證信已寄送」，顯示「已寄送驗證信至」與 `new@example.com`、提示「請前往信箱完成驗證」與「重新寄送驗證信（60 秒）」

#### Scenario: 別的帳號待驗證中的 Email 不算已被使用

- **WHEN** 另一個帳號有一筆待驗證的變更、新 Email 是 `new@example.com`，使用者送出 `new@example.com`
- **THEN** 系統回覆 `201`，驗證信寄到 `new@example.com`，畫面沒有顯示已被使用

#### Scenario: 還沒完成註冊的 Email 不算已被使用

- **WHEN** 有人用 `new@example.com` 送出註冊、還沒點驗證連結，使用者送出 `new@example.com`
- **THEN** 系統回覆 `201`，驗證信寄到 `new@example.com`，畫面沒有顯示已被使用

### Requirement: 新 Email 已被使用時不建立變更

新 Email 正規化後等於自己目前的 Email，或已是任何帳號（含停用與已匿名化的帳號）的 Email 時，`POST /api/v1/email-changes` SHALL 回 `409 ACCOUNT_EMAIL_IN_USE`，不建立待驗證變更、不寄信；畫面 SHALL 在新 Email 欄下方顯示「這個電子郵件已被使用，請換一個」（英文 `This email is already in use. Try a different one.`），欄位值保留。

來源：規格 01-04 §換 Email 第 4 條、§卡控機制「新 Email 已經有別的帳號在用」「新 Email 與目前的 Email 相同」、Q32、Q41；Scenario 01-04-S20、S84、S105、S106；`api-contract.md` §createEmailChange 錯誤。

#### Scenario: 新 Email 已被使用

- **WHEN** `taken@example.com` 已是另一個帳號的 Email，使用者送出它
- **THEN** `POST /api/v1/email-changes` 回覆 `409`，`code` 為 `"ACCOUNT_EMAIL_IN_USE"`，`data` 為 `null`
- **AND** 沒有交出任何信，之後 `GET /api/v1/current-profile` 的 `data.pendingEmailChange` 為 `null`

#### Scenario: 新 Email 與目前的相同

- **WHEN** 目前的 Email 是 `amy@example.com`，使用者送出 `Amy@Example.com`
- **THEN** 系統回覆 `409 ACCOUNT_EMAIL_IN_USE`，畫面顯示已被使用，沒有建立變更請求，沒有寄信

#### Scenario: 新 Email 已被使用的說明字面

- **WHEN** 介面為繁體中文，使用者在新 Email 欄填了別的帳號在用的 Email 並送出
- **THEN** 新 Email 欄正下方以 `role="alert"` 顯示「這個電子郵件已被使用，請換一個」，欄位仍是剛填的值，畫面仍在輸入狀態

#### Scenario: 英文介面的已被使用說明

- **WHEN** 介面為英文，使用者在新 Email 欄填了別的帳號在用的 Email 並送出
- **THEN** 新 Email 欄下方顯示 `This email is already in use. Try a different one.`

### Requirement: 有本地密碼時送出新 Email 先確認現有密碼

帳號有本地密碼時，`POST /api/v1/email-changes` SHALL 以 `currentPassword` 確認現有密碼：不相符、省略或為 `null` 回 `400 ACCOUNT_CURRENT_PASSWORD_INVALID`；這一段登入狀態在改密碼、連結 Google、換 Email 三處合計已輸錯 10 次且未滿 30 分鐘時回 `429 ACCOUNT_REAUTH_LIMITED`，即使密碼正確。兩者都不建立變更、不寄信、不計入換 Email 次數。沒有本地密碼時 MUST NOT 看 `currentPassword`。

來源：規格 01-04 §換 Email 第 13 條、§密碼設定 第 11 條、§卡控機制「帳號有本地密碼，送出新 Email」、Q38、Q45；Scenario 01-04-S114、S115；`api-contract.md` §共用約定 現有密碼的嘗試次數。

#### Scenario: 換 Email 時現有密碼錯誤

- **WHEN** 有本地密碼的使用者在輸入狀態填合法的新 Email 與錯的現有密碼，點「下一步」
- **THEN** `POST /api/v1/email-changes` 回覆 `400`，`code` 為 `"ACCOUNT_CURRENT_PASSWORD_INVALID"`
- **AND** 現有密碼欄下以 `role="alert"` 顯示「現有密碼錯誤」，沒有交出任何信，`pendingEmailChange` 仍為 `null`

#### Scenario: 換 Email 的輸錯次數與改密碼合計

- **WHEN** 同一段登入狀態以錯的現有密碼送出 `PUT /api/v1/current-password` 6 次、`POST /api/v1/email-changes` 4 次，接著以正確的現有密碼與合法的新 Email 送出 `POST /api/v1/email-changes`
- **THEN** 系統回覆 `429`，`code` 為 `"ACCOUNT_REAUTH_LIMITED"`，回應沒有 `Retry-After`
- **AND** 現有密碼欄下顯示「嘗試次數過多，請 30 分鐘後再試」，沒有建立變更請求，沒有寄信

#### Scenario: 有本地密碼卻沒送現有密碼就換 Email

- **WHEN** 有本地密碼的呼叫端送出 `POST /api/v1/email-changes`，body 為 `{"newEmail": "new@example.com"}`
- **THEN** 系統回覆 `400 ACCOUNT_CURRENT_PASSWORD_INVALID`，沒有寄信

#### Scenario: 沒有本地密碼的帳號送出時不看現有密碼

- **WHEN** 沒有本地密碼的帳號送出 body 為 `{"newEmail": "new@example.com", "currentPassword": "whatever"}` 的 `POST /api/v1/email-changes`
- **THEN** 系統回覆 `201`，這一次不計入現有密碼的輸錯次數

### Requirement: 每個帳號每小時送出加重新寄送最多五次

同一個帳號從這一小時第一次起算，送出新 Email 與重新寄送合計第 6 次起，系統 SHALL 回 `429 ACCOUNT_EMAIL_CHANGE_LIMITED`，不建立或改動待驗證變更、不寄信，已寄出的連結照常可用；回應 MUST NOT 帶 `Retry-After`、次數或剩餘時間。通過部署與現有密碼檢查之後的每一次都算，含回 `409 ACCOUNT_EMAIL_IN_USE` 與寄不出的那一次；現有密碼錯、冷卻被擋、`404`、沒有寄信服務、`422` 不算。

來源：規格 01-04 §換 Email 第 15 條、§卡控機制「一小時內送出新 Email 與重新寄送驗證信已合計 5 次」、§邊界情況、Q47；Scenario 01-04-S120、S121、S122；`api-contract.md` §共用約定 換 Email 的次數。

#### Scenario: 每小時第六次送出新 Email 被擋

- **WHEN** 這個帳號這一小時已送出新 Email 3 次、重新寄送 2 次，再送出一個合法且沒被使用的新 Email
- **THEN** `POST /api/v1/email-changes` 回覆 `429`，`code` 為 `"ACCOUNT_EMAIL_CHANGE_LIMITED"`，沒有 `Retry-After`
- **AND** 新 Email 欄下方顯示「變更電子郵件的次數過多，請 1 小時後再試」，欄位值保留，沒有寄信，`pendingEmailChange` 仍是前一筆

#### Scenario: 每小時第六次重新寄送被擋

- **WHEN** 這個帳號這一小時送出新 Email 與重新寄送已合計 5 次，冷卻已結束，使用者點「重新寄送驗證信」
- **THEN** `POST /api/v1/email-change-resends` 回覆 `429 ACCOUNT_EMAIL_CHANGE_LIMITED`，按鈕下方顯示「變更電子郵件的次數過多，請 1 小時後再試」，沒有寄信
- **AND** 前一封信的連結點開後照常換成新的 Email

#### Scenario: 英文介面的次數過多

- **WHEN** 介面為英文，這個帳號這一小時已合計 5 次，再送出一個合法的新 Email
- **THEN** 新 Email 欄下方顯示 `Too many email change requests. Try again in an hour.`

#### Scenario: 已被使用的那一次也計入次數

- **WHEN** 同一個帳號這一小時送出 5 次都回覆 `409 ACCOUNT_EMAIL_IN_USE`，第 6 次送出合法且沒被使用的新 Email
- **THEN** 第 6 次回覆 `429 ACCOUNT_EMAIL_CHANGE_LIMITED`

#### Scenario: 冷卻被擋的重新寄送不計入次數

- **WHEN** 這個帳號這一小時已送出新 Email 4 次，剛寄出不到 60 秒時又送出 3 次 `POST /api/v1/email-change-resends`（都回覆 `429 ACCOUNT_EMAIL_CHANGE_COOLDOWN`），過了 60 秒再重新寄送一次
- **THEN** 最後一次回覆 `201`，寄出新的驗證信

#### Scenario: 現有密碼錯不計入換 Email 次數

- **WHEN** 同一個帳號這一小時以錯的現有密碼送出 5 次（都回覆 `400`），再以正確的現有密碼送出合法的新 Email
- **THEN** 系統回覆 `201`

### Requirement: 同時只有一筆待驗證的變更

一個帳號同一時間 SHALL 只有一筆待驗證的 Email 變更：送出另一個新 Email 時新的取代舊的，舊連結立刻不能用，即使還沒過期；送出另一個新 Email MUST NOT 受重新寄送的 60 秒冷卻限制。

來源：規格 01-04 §換 Email 條下註「同一時間只能有一筆」「60 秒冷卻只管重新寄送」、§邊界情況「在新 Email 還沒驗證時又送一個別的」「剛寄出驗證信不到 60 秒就送出另一個新 Email」、Q31；Scenario 01-04-S31、S32、S83。

#### Scenario: 送出第二個新 Email

- **WHEN** 使用者已有一筆待驗證的變更（`first@example.com`），送出另一個合法且沒被使用的 `second@example.com`
- **THEN** 系統回覆 `201`，`GET /api/v1/current-profile` 的 `data.pendingEmailChange.email` 為 `"second@example.com"`
- **AND** 寄到 `first@example.com` 的連結點開後顯示連結無法使用的面板

#### Scenario: 被蓋掉的舊連結失效

- **WHEN** 舊的待驗證變更被新的蓋掉、舊連結還沒過期，使用者點開舊連結
- **THEN** `POST /api/v1/email-change-verifications` 回覆 `400 ACCOUNT_LINK_UNUSABLE`，Email 沒有換掉

#### Scenario: 送出另一個新 Email 不受冷卻限制

- **WHEN** 剛寄出驗證信不到 60 秒，使用者送出另一個合法且沒被使用的新 Email
- **THEN** 系統回覆 `201`，寄出新的驗證信，舊連結失效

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

### Requirement: 重新寄送驗證信與六十秒冷卻

`POST /api/v1/email-change-resends` SHALL 為自己的待驗證變更寄出一條新連結並回 `201`，`data` 同送出的形狀、`resendAvailableInSeconds` 為 `60`；前一封的連結立刻不能用，新連結的 30 分鐘從這一次起算。距上一次寄信（送出或重新寄送）不到 60 秒時 SHALL 回 `429 ACCOUNT_EMAIL_CHANGE_COOLDOWN`、不寄信；沒有沒過期的待驗證變更時回 `404 ACCOUNT_EMAIL_CHANGE_NOT_FOUND`。冷卻中按鈕停用並逐秒倒數。

來源：規格 01-04 §換 Email 條下註「重新寄送有冷卻時間」「重新寄送寄出的是一條新連結」、§卡控機制「重新寄送驗證信距上一次不到 60 秒」、Q31、Q42；Scenario 01-04-S25、S30、S80、S81、S107、S108、S109；`api-contract.md` §createEmailChangeResend。

#### Scenario: 冷卻時間內重新寄送

- **WHEN** 剛寄出驗證信不到 60 秒，使用者查看並點「重新寄送驗證信」
- **THEN** 按鈕停用，點了沒有送出請求，沒有再寄信
- **AND** 繞過畫面送出 `POST /api/v1/email-change-resends` 回覆 `429`，`code` 為 `"ACCOUNT_EMAIL_CHANGE_COOLDOWN"`，`data` 為 `null`，沒有寄信

#### Scenario: 冷卻結束後可以重新寄送

- **WHEN** 距上次寄信超過 60 秒，使用者點「重新寄送驗證信」
- **THEN** `POST /api/v1/email-change-resends` 回覆 `201`，`data` 為 `{"email": <同一個新 Email>, "resendAvailableInSeconds": 60}`，寄出一封新的驗證信，畫面顯示「驗證信已重新寄送」

#### Scenario: 重新寄送讓前一封的連結失效

- **WHEN** 冷卻結束後點了「重新寄送」，使用者點開前一封信的連結
- **THEN** 顯示連結無法使用的面板，Email 沒有換掉

#### Scenario: 重新寄送的連結從新的那封起算

- **WHEN** 第一封驗證信寄出 25 分鐘後重新寄送，使用者在重新寄送後第 20 分鐘點開新的連結
- **THEN** Email 換成新的

#### Scenario: 冷卻中重新寄送按鈕顯示倒數

- **WHEN** 距上一次寄信 20 秒，使用者查看「重新寄送」按鈕
- **THEN** 按鈕停用，字樣是「重新寄送驗證信（40 秒）」，一秒後變成「重新寄送驗證信（39 秒）」

#### Scenario: 倒數結束後按鈕恢復

- **WHEN** 「重新寄送」按鈕正在倒數、剩最後 1 秒，倒數結束
- **THEN** 按鈕恢復成「重新寄送驗證信」並可以點

#### Scenario: 英文介面的冷卻按鈕

- **WHEN** 介面為英文，距上一次寄信 20 秒，使用者查看「重新寄送」按鈕
- **THEN** 按鈕停用，字樣是 `Resend verification email (40s)`

#### Scenario: 沒有待驗證的變更時重新寄送

- **WHEN** 帳號沒有待驗證的變更，或那筆已超過 30 分鐘，呼叫端送出 `POST /api/v1/email-change-resends`，body 為 `{}`
- **THEN** 系統回覆 `404`，`code` 為 `"ACCOUNT_EMAIL_CHANGE_NOT_FOUND"`，沒有寄信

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

### Requirement: 寄不出驗證信時不建立變更並可重試

有設定寄信服務、但這一次驗證信排不進寄送時，`POST /api/v1/email-changes` SHALL 回 `503 ACCOUNT_EMAIL_CHANGE_QUEUE_UNAVAILABLE`，待驗證變更回到送出前的樣子（之前沒有就沒有，之前有就連同舊連結照常可用）；畫面在區塊內顯示「平台暫時沒有回應，請稍後再試。」，新 Email 欄保留，不進已寄送狀態。重新寄送失敗時前一封的連結 MUST 照常可用。

來源：規格 01-04 §邊界情況「已設定寄信服務，但這一次寄不出換 Email 的驗證信」、Q9、Q23；Scenario 01-04-S29；`api-contract.md` §createEmailChange 錯誤 `503`。

#### Scenario: 寄不出驗證信時可以重試

- **WHEN** 已設定寄信服務但這一次寄不出，使用者送出合法的新 Email
- **THEN** `POST /api/v1/email-changes` 回覆 `503`，`code` 為 `"ACCOUNT_EMAIL_CHANGE_QUEUE_UNAVAILABLE"`
- **AND** 畫面顯示「平台暫時沒有回應，請稍後再試。」，新 Email 欄仍是剛填的值，`pendingEmailChange` 為 `null`

#### Scenario: 已有待驗證變更時寄不出不影響舊連結

- **WHEN** 使用者已有一筆待驗證的變更，再送出另一個新 Email 時寄不出，回覆 `503`
- **THEN** `pendingEmailChange.email` 仍是原本那一個，原本那封信的連結點開後照常換成原本的新 Email

### Requirement: 換 Email 驗證信的寫法

換 Email 驗證信 SHALL 只寄到新 Email，同一封先寫繁體中文、後寫英文，不看送出時的介面語言；有純文字內文；只含一條 `{PUBLIC_BASE_URL}/account/verify-email-change#token=<權杖>` 形式的連結。信 MUST NOT 寫帳號狀態或連結有效期；舊 Email MUST NOT 收到任何信。

來源：規格 01-04 §換 Email 第 11 條、Q36；規格 01-02 Q16、規格 01-03 Q18（同一套寫法）；Scenario 01-04-S91；`api-contract.md` §createEmailChangeVerification Request。

#### Scenario: 換 Email 驗證信的寫法

- **WHEN** 介面為英文、目前 Email 為 `amy@example.com` 的使用者送出新 Email `new@example.com` 並成功
- **THEN** 只交出一封信，收件者是 `new@example.com`；主旨與內文的繁體中文段落在英文之前，有純文字內文
- **AND** 純文字與 HTML 內文各只含一條以 `/account/verify-email-change#token=` 開頭的連結，不含「停用」「匿名化」或分鐘數
- **AND** 沒有任何信寄到 `amy@example.com`

### Requirement: 驗證完成前登入用的仍是目前的 Email

待驗證變更還沒完成時，以目前的 Email 與密碼登入 SHALL 照常成功，以新 Email 登入 SHALL 回 `401 ACCOUNT_INVALID_CREDENTIALS`。

來源：規格 01-04 §換 Email 第 5 條、§卡控機制「新 Email 還沒驗證」；Scenario 01-04-S21、S22。

#### Scenario: 驗證前舊 Email 仍可登入

- **WHEN** 目前 Email 為 `amy@example.com` 的帳號有一筆新 Email 為 `new@example.com` 的待驗證變更，以 `amy@example.com` 與正確密碼送出 `POST /api/v1/sessions`
- **THEN** 系統回覆 `201`

#### Scenario: 驗證前新 Email 登不進來

- **WHEN** 同一個帳號以 `new@example.com` 與正確密碼送出 `POST /api/v1/sessions`
- **THEN** 系統回覆 `401`，`code` 為 `"ACCOUNT_INVALID_CREDENTIALS"`

### Requirement: 點有效的驗證連結換成新 Email

落地頁 `/account/verify-email-change` SHALL 讀出網址 fragment 的連結值、從網址移除，送一次 `POST /api/v1/email-change-verifications`。連結可用時系統 SHALL 把帳號 Email 換成新的、刪掉這筆待驗證變更，回 `204` 沒有 body；之後只有新 Email 能登入。這一台的登入屬於被換 Email 的帳號時，回應清掉三個登入 cookie，畫面不顯示任何說明、直接前往登入頁。

來源：規格 01-04 §換 Email 第 6–8 條、§邊界情況「驗證成功後用舊 Email 登入」「換 Email 驗證成功或連結 Google 帳號成功後，操作的這一台」、Q12、Q29；Scenario 01-04-S23、S24、S76；`api-contract.md` §createEmailChangeVerification。

#### Scenario: 驗證成功後只有新 Email 能登入

- **WHEN** 目前 Email 為 `amy@example.com` 的帳號點了新 Email 為 `new@example.com` 的有效驗證連結，之後分別以兩個 Email 與正確密碼送出 `POST /api/v1/sessions`
- **THEN** 點連結的 `POST /api/v1/email-change-verifications` 回覆 `204`、沒有 body
- **AND** 以 `new@example.com` 登入回覆 `201`，以 `amy@example.com` 登入回覆 `401 ACCOUNT_INVALID_CREDENTIALS`
- **AND** 同一條連結再送一次回覆 `400 ACCOUNT_LINK_UNUSABLE`

#### Scenario: 驗證成功後所有裝置都要重新登入

- **WHEN** 使用者在裝置 A、B 都登入著，並在 A 完成 Email 驗證，之後在 B 繼續操作
- **THEN** B 下一次送出 `GET /api/v1/current-session` 回覆 `401 AUTH_REQUIRED`，延續回覆 `401`，B 被帶回登入頁並看到「驗證失敗，請重新登入」；之後以新 Email 登入成功

#### Scenario: 換 Email 驗證成功後這一台回到登入頁

- **WHEN** 使用者在這一台已登入、有一筆待驗證的變更，在這一台點開還有效的驗證連結
- **THEN** 回應清掉 `__Host-ls_at`、`__Host-ls_rt`、`__Host-ls_csrf` 三個 cookie，網址變為 `/account/login`，畫面沒有任何成功或被動登出的說明
- **AND** 網址列與瀏覽紀錄裡找不到那個連結值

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

### Requirement: 在另一個帳號登入的瀏覽器點驗證連結

點連結的瀏覽器登入的是另一個帳號時，系統 SHALL 只讓被換 Email 的帳號所有登入狀態失效，回應 MUST NOT 清除或改動這個瀏覽器的 cookie；這個瀏覽器原本的登入照常可用。

來源：規格 01-04 §換 Email 第 8 條、§邊界情況「在登入著另一個帳號的瀏覽器點開驗證連結」、Q50；Scenario 01-04-S132。

#### Scenario: 在另一個帳號登入的瀏覽器點驗證連結

- **WHEN** 瀏覽器登入著帳號乙，帳號甲有一筆待驗證的變更，在這個瀏覽器點開帳號甲的驗證連結
- **THEN** 回覆 `204`，回應沒有 `Set-Cookie`；帳號甲的 Email 換成新的，帳號甲所有裝置下一個請求回覆 `401`
- **AND** 這個瀏覽器之後送出 `GET /api/v1/current-session` 回覆 `200`，`data.user` 是帳號乙

### Requirement: 落地頁檢查連結沒有回應時可以重試

檢查連結時連不上平台、逾時或收到 `5xx` 時，落地頁 SHALL 顯示副標「連結尚未確認」、「平台暫時沒有回應，請稍後再試。」與「重試」，什麼都沒改、連結仍可用。點「重試」SHALL 以同一個連結值再送一次，送出中「重試」停用；重新整理 MUST NOT 再送同一個連結。

來源：規格 01-04 §換 Email 第 17 條與條下註、§邊界情況「檢查驗證連結時平台沒有回應」、Q44、Q49；規格 01-02 §註冊成功 第 7–9 條；Scenario 01-04-S127–S131；issue #1017 維護者決議 10（clarification Q10：點換 Email 連結先鎖帳號再讀，`409 ACCOUNT_UPDATE_CONFLICT` 不再發生）；本 change `api-contract.md` §createEmailChangeVerification。

#### Scenario: 換 Email 落地頁平台沒有回應時可以重試

- **WHEN** 使用者點了還可用的換 Email 驗證連結，`POST /api/v1/email-change-verifications` 回覆 `503`
- **THEN** 卡片標題「變更電子郵件」、副標「連結尚未確認」，顯示「平台暫時沒有回應，請稍後再試。」與「重試」，Email 沒有換掉

#### Scenario: 換 Email 落地頁點重試再檢查一次

- **WHEN** 落地頁顯示「重試」，平台已恢復、連結還可用，使用者點「重試」
- **THEN** 以同一個連結值送出 1 次驗證請求，回覆 `204`，Email 換成新的，所有裝置的登入狀態全部失效

#### Scenario: 換 Email 落地頁重試中按鈕停用

- **WHEN** 落地頁顯示「重試」，使用者點「重試」後在回應前再連點三次
- **THEN** 「重試」已停用，只送出 1 次驗證請求

#### Scenario: 換 Email 落地頁重試後仍沒有回應

- **WHEN** 落地頁顯示「重試」，平台仍然沒有回應，使用者點「重試」
- **THEN** 畫面停在副標「連結尚未確認」與同一句說明，「重試」恢復可按

#### Scenario: 換 Email 落地頁重新整理不會重試

- **WHEN** 落地頁因平台沒有回應而顯示「重試」，使用者重新整理這一頁
- **THEN** 沒有送出任何驗證請求，Email 沒有換掉

#### Scenario: 驗證時帳號剛被改過

- **WHEN** 使用者點了換 Email 驗證連結，驗證請求讀到連結之後，系統管理員先把這個帳號的 Email 改成另一個值並完成
- **THEN** 落地頁顯示連結無法使用的面板（與「驗證連結過期」同一個面板），不顯示副標「連結尚未確認」與「重試」
- **AND** 另一筆改動只改了姓名時，Email 換成新的，畫面前往登入頁；兩種情況都不出現「重試」

### Requirement: 換 Email 只限已登入的本人

送出新 Email 與重新寄送 SHALL 只作用在呼叫者自己的帳號，路徑、query 與 body MUST NOT 接受帳號識別碼；沒有可通行登入狀態回 `401 AUTH_REQUIRED`，帶登入 cookie 而 CSRF 不符回 `403 CSRF_FAILED`，`account.profile.edit` 被關掉回 `403 PERMISSION_DENIED`，body 欄位不合規則或有未宣告的欄位回 `422 VALIDATION_FAILED`，都不寫、不寄。三種系統角色行為相同。

來源：PRD §權限矩陣「01 帳號」`R/E (o)`；規格 01-04 §使用角色；`api-contract.md` §共用約定 權限與帳號來源、拒絕順序。

#### Scenario: 未登入送出換 Email

- **WHEN** 沒有任何 cookie 的呼叫端送出 `POST /api/v1/email-changes`
- **THEN** 系統回覆 `401`，`code` 為 `"AUTH_REQUIRED"`，`data` 與 `errors` 為 `null`，沒有寄信

#### Scenario: 帶登入 cookie 卻沒有 CSRF 標頭

- **WHEN** 帶有效登入 cookie、沒有 `X-CSRF-Token` 的呼叫端送出合格的 `POST /api/v1/email-changes`
- **THEN** 系統回覆 `403`，`code` 為 `"CSRF_FAILED"`，沒有建立變更、沒有寄信

#### Scenario: 編輯權限被關掉時回 403

- **WHEN** 角色權限設定把平台成員的 `account.profile.edit` 關掉，平台成員送出 `POST /api/v1/email-changes` 與 `POST /api/v1/email-change-resends`
- **THEN** 兩者都回覆 `403`，`code` 為 `"PERMISSION_DENIED"`，`data` 為 `null`

#### Scenario: 送出帶帳號識別碼或格式不合

- **WHEN** 呼叫端送出 `POST /api/v1/email-changes`，body 分別為 `{"newEmail": "new@example.com", "userId": "<另一個帳號>"}`、`{"newEmail": "not-an-email"}`、新 Email 正規化後超過 254 字元
- **THEN** 三者都回覆 `422`，`code` 為 `"VALIDATION_FAILED"`，沒有建立變更、沒有寄信，另一個帳號的待驗證變更不受影響

#### Scenario: 系統管理員與平台成員換 Email 結果相同

- **WHEN** 平台成員、系統管理員與 Seeder 管理員各自送出合法的新 Email
- **THEN** 三者都回覆 `201`，`data` 只含自己的新 Email 與 `60`

### Requirement: 換 Email 的畫面在窄螢幕同樣完整

輸入新 Email 的狀態、驗證信已寄送狀態、Email 列的待驗證提示與落地頁 SHALL 在桌機與手機寬度都讀得完、按得到：不重疊、不遮擋、不需要左右滑動，說明與錯誤句換行不截斷；手機寬度時欄位與按鈕單欄堆疊。

來源：規格 01-04 §不同螢幕寬度的呈現 第 2、3 條；`ui-design.md` §版面與控制項對照 區塊三至六。

#### Scenario: 手機寬度看完換 Email 的兩個狀態

- **WHEN** 視窗寬度 390px，使用者依序開啟輸入狀態（顯示「這個電子郵件已被使用，請換一個」）與驗證信已寄送狀態
- **THEN** 頁面沒有水平捲軸，說明與錯誤句完整顯示，「返回個人設定」「下一步」「重新寄送驗證信」都可點且沒有被遮住

#### Scenario: 手機寬度看完待驗證提示與落地頁

- **WHEN** 視窗寬度 390px，使用者開啟有待驗證變更的個人設定頁，以及換 Email 落地頁的失效面板
- **THEN** 待驗證提示完整換行、「重新寄送驗證信」可點；落地頁卡片不超出畫面，面板按鈕可點

### Requirement: 換 Email 不碰任務資料

換 Email 的三個端點、`pendingEmailChange` 欄位與驗證信 SHALL 只處理呼叫者（或連結所屬帳號）的 Email、連結與登入狀態；回應與信件 MUST NOT 含任何任務、資料集、標記、標準答案或測試集辨識資訊，連結權杖、雜湊與到期時間 MUST NOT 出現在任何回應。

來源：AGENTS.md Hard Rule 6；`api-contract.md` §共用約定 測試集答案隔離、各端點的欄位遮蔽。

#### Scenario: 標記員換 Email 的回應不含任務與權杖資料

- **WHEN** 身為某任務標記員的平台成員送出新 Email 成功，再送出 `GET /api/v1/current-profile`
- **THEN** 兩個回應的 `data` 鍵集合分別恰好是 `{email, resendAvailableInSeconds}` 與個人資料的十個鍵，序列化後不含連結權杖、`token`、`tokenHash`、`expiresAt` 或任何任務、標準答案欄位

### Requirement: 系統管理員停用帳號時取消待驗證的 Email 變更

系統管理員停用一個帳號時，系統 SHALL 在同一件事裡取消這個帳號待驗證的 Email 變更；之後重新啟用這個帳號，那筆變更 MUST NOT 恢復，它的驗證連結 MUST 回 `400 ACCOUNT_LINK_UNUSABLE`，Email 不變。

來源：規格 01-04 §換 Email 第 12 條、§已確認決議 Q34；規格 06-01 §停用與啟用。

#### Scenario: 停用後重新啟用待驗證的連結仍失效

- **WHEN** 使用者有一筆待驗證的變更（新 Email 為 `new@example.com`），系統管理員停用他再重新啟用，使用者點開那封驗證信的連結
- **THEN** 回覆 `400 ACCOUNT_LINK_UNUSABLE`，顯示連結無法使用的面板，帳號 Email 仍是停用前的那一個
- **AND** 使用者重新登入後，個人設定的 Email 列下方沒有待驗證的提示，也可以再送出一個新的 Email 變更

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

### Requirement: 重新寄送時帳號剛被停用或刪除就不寄

`POST /api/v1/email-change-resends` 讀過待驗證變更之後、換掉連結之前，呼叫者的帳號被停用或刪除（含帳號列已不存在）時，系統 SHALL 回 `401 AUTH_REQUIRED`，MUST NOT 換掉連結、MUST NOT 寄信、MUST NOT 計入每小時五次；結果與請求開始時帳號就已停用相同，不再回 `404 ACCOUNT_EMAIL_CHANGE_NOT_FOUND` 或 `429 ACCOUNT_EMAIL_CHANGE_COOLDOWN`。

來源：規格 01-04 §換 Email 條下註「重新寄送有冷卻時間」、§卡控機制；規格 01-05 §卡控機制「帳號已停用 → 拒絕任何操作」、§帳號被改動時登入狀態失效；issue #1017 §預期調整；維護者決議 1、2、5（clarification Q1、Q2、Q5）；本 change `api-contract.md` §createEmailChangeResend 錯誤 `401`；backend-agent-rules B16（新）。

#### Scenario: 重新寄送驗證信時帳號剛被停用

- **WHEN** 使用者有一筆待驗證的變更且冷卻已過，送出 `POST /api/v1/email-change-resends`，讀過待驗證變更之後、換掉連結之前，系統管理員停用這個帳號並完成
- **THEN** 系統回覆 `401`，`code` 為 `"AUTH_REQUIRED"`，`data` 為 `null`
- **AND** 沒有寄出任何信、沒有排進寄送佇列，這一小時的送出加重新寄送次數沒有增加，前一封信的連結沒有被這次請求換掉

#### Scenario: 重新寄送驗證信時帳號剛被刪除

- **WHEN** 使用者有一筆待驗證的變更且冷卻已過，送出 `POST /api/v1/email-change-resends`，讀過待驗證變更之後、換掉連結之前，系統管理員刪除這個帳號並完成
- **THEN** 系統回覆 `401`，`code` 為 `"AUTH_REQUIRED"`，`data` 為 `null`，沒有寄出任何信，次數沒有增加

### Requirement: 寄不出驗證信時的還原不寫回已刪除的帳號

送出新 Email 或重新寄送的驗證信排不進寄送、要把待驗證變更還原時，系統 SHALL 先鎖住並重讀帳號，確認帳號列仍存在，才還原。帳號在寄信與還原之間被刪除時，刪除是匿名化、帳號列仍在，但刪除已取消這次寫入的待驗證變更；還原 MUST NOT 寫回任何待驗證變更。回應維持原本的 `503 ACCOUNT_EMAIL_CHANGE_QUEUE_UNAVAILABLE` 或 `409 ACCOUNT_EMAIL_CHANGE_UNAVAILABLE`。

來源：規格 01-04 §邊界情況「已設定寄信服務，但這一次寄不出換 Email 的驗證信」、Q23；規格 06-01 §刪除帳號、Q18；issue #1017 §預期調整；維護者決議 1（clarification Q1）；本 change `api-contract.md` §createEmailChangeResend 錯誤 `503`；backend-agent-rules B16（新）。

#### Scenario: 寄不出驗證信時的還原也先鎖住帳號

- **WHEN** 使用者送出合法的新 Email，寫入待驗證變更之後驗證信排不進寄送，還原之前系統管理員刪除這個帳號並完成
- **THEN** `POST /api/v1/email-changes` 回覆 `503`，`code` 為 `"ACCOUNT_EMAIL_CHANGE_QUEUE_UNAVAILABLE"`
- **AND** 帳號仍是匿名化後的樣子，刪除取消的那一筆待驗證變更沒有被寫回，這個帳號沒有任何待驗證的變更，回應沒有其他錯誤

#### Scenario: 寄不出驗證信時帳號仍在就照常還原

- **WHEN** 使用者已有一筆待驗證的變更，再送出另一個新 Email 時驗證信排不進寄送，帳號在這段期間沒有被刪除
- **THEN** 回覆 `503`，`code` 為 `"ACCOUNT_EMAIL_CHANGE_QUEUE_UNAVAILABLE"`；`pendingEmailChange.email` 仍是原本那一個，原本那封信的連結點開後照常換成原本的新 Email

### Requirement: 點換 Email 連結時同一帳號的其他改動先完成就依結果判斷

`POST /api/v1/email-change-verifications` 讀到連結之後，同一帳號的另一筆改動先完成時，系統 SHALL 等那一筆結束，以結束後的帳號狀態判斷連結能不能用：連結因此不能用時回 `400 ACCOUNT_LINK_UNUSABLE`、什麼都不改；仍能用時照常完成並回 `204`。這個端點 MUST NOT 回 `409`，API 文件也不宣告 `409`。

來源：規格 01-04 §換 Email 第 6–8 條、§卡控機制、§邊界情況「系統管理員改 Email 時使用者有待驗證的變更」；issue #1017 §預期調整；維護者決議 10（clarification Q10）；本 change `api-contract.md` §createEmailChangeVerification；backend-agent-rules B16（新）。

#### Scenario: 驗證時同一帳號的另一筆改動先完成

- **WHEN** 點連結的請求讀到連結之後、改 Email 之前，另一筆改動同一個帳號的交易先 commit：分別為系統管理員把這個帳號的 Email 改成另一個值、本人只改了姓名
- **THEN** 驗證等那一筆結束後才判斷：Email 被系統管理員改掉時回覆 `400`，`code` 為 `"ACCOUNT_LINK_UNUSABLE"`，帳號的 Email 仍是系統管理員改的值；只改了姓名時回覆 `204`，Email 換成待驗證的新 Email
- **AND** 兩種情況都不回覆 `409`，`POST /api/v1/email-change-verifications` 的 API 文件也不宣告 `409`
